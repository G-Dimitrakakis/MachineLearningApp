"""Small Celery tasks used to verify the worker during Day 6."""

import logging
from io import BytesIO

from celery import shared_task
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from .models import TrainedModel, TrainingJob
from .training_options import CLASSIFIER_LABELS, TrainingValidationError

logger = logging.getLogger(__name__)


def _delete_artifact(model, artifact_name):
    """Best-effort cleanup if storage succeeded but database persistence failed."""
    if model is None or not artifact_name:
        return
    try:
        model.model_file.storage.delete(artifact_name)
    except Exception:
        logger.exception("Could not remove orphaned model artifact %s", artifact_name)


@shared_task(name="ml.celery_health_check")
def celery_health_check():
    """Return a simple result to confirm that a worker can execute tasks."""
    return "celery worker ready"


@shared_task(name="ml.train_classification_job")
def train_classification_job(job_id):
    """Train and persist each selected classifier for one existing job."""
    job = TrainingJob.objects.select_related("dataset").get(pk=job_id)
    if job.status == TrainingJob.Status.COMPLETED:
        return {"job_id": job.pk, "status": job.status}

    algorithms = job.algorithms or [job.algorithm]
    job.status = TrainingJob.Status.RUNNING
    job.started_at = timezone.now()
    job.completed_at = None
    job.error_message = ""
    job.progress = {
        "completed": 0,
        "total": len(algorithms),
        "current_algorithm": algorithms[0],
        "stage": "training",
    }
    job.save(
        update_fields=(
            "status",
            "started_at",
            "completed_at",
            "error_message",
            "progress",
        )
    )

    trained_model = None
    artifact_name = None
    try:
        import joblib

        from .training import fit_classifier

        comparison = len(algorithms) > 1
        classifier_results = []
        fitted_models = {}
        fitted_metadata = {}

        for index, algorithm in enumerate(algorithms):
            classifier_results.append(
                {
                    "algorithm": algorithm,
                    "algorithm_label": CLASSIFIER_LABELS[algorithm],
                    "status": "RUNNING",
                    "metrics": {},
                    "hyperparameters": {},
                    "error_message": "",
                }
            )
            job.progress = {
                "completed": index,
                "total": len(algorithms),
                "current_algorithm": algorithm,
                "stage": "training",
            }
            if comparison:
                job.metrics = {
                    "comparison": True,
                    "classifiers": classifier_results,
                }
                job.save(update_fields=("metrics", "progress"))
            else:
                job.save(update_fields=("progress",))

            try:
                pipeline, metrics, params, metadata = fit_classifier(
                    job.dataset,
                    algorithm,
                    job.hyperparameters if not comparison else {},
                )
                fitted_models[algorithm] = pipeline
                fitted_metadata[algorithm] = metadata
                classifier_results[-1].update(
                    {
                        "status": "COMPLETED",
                        "metrics": metrics,
                        "hyperparameters": params,
                    }
                )
            except TrainingValidationError as error:
                classifier_results[-1].update(
                    {"status": "FAILED", "error_message": str(error)}
                )
            except Exception:
                logger.exception(
                    "Classifier %s in training job %s failed", algorithm, job.pk
                )
                classifier_results[-1].update(
                    {
                        "status": "FAILED",
                        "error_message": (
                            "This classifier failed unexpectedly. "
                            "Other selected classifiers will still be evaluated."
                        ),
                    }
                )

            has_next = index + 1 < len(algorithms)
            job.progress = {
                "completed": index + 1,
                "total": len(algorithms),
                "current_algorithm": algorithms[index + 1] if has_next else None,
                "stage": "training" if has_next else "saving",
            }
            if comparison:
                job.metrics = {
                    "comparison": True,
                    "classifiers": classifier_results,
                }
                job.save(update_fields=("metrics", "progress"))
            else:
                job.save(update_fields=("progress",))

        if not fitted_models:
            job.status = TrainingJob.Status.FAILED
            job.error_message = (
                classifier_results[0]["error_message"]
                if not comparison
                else "All selected classifiers failed. Review their results."
            )
            job.metrics = (
                {"comparison": True, "classifiers": classifier_results}
                if comparison
                else {}
            )
            job.progress = {
                "completed": len(algorithms),
                "total": len(algorithms),
                "current_algorithm": None,
                "stage": "failed",
            }
            job.completed_at = timezone.now()
            job.save(
                update_fields=(
                    "status",
                    "metrics",
                    "error_message",
                    "progress",
                    "completed_at",
                )
            )
            return {"job_id": job.pk, "status": job.status}

        successful_results = [
            result for result in classifier_results if result["status"] == "COMPLETED"
        ]
        best_result = max(
            successful_results,
            key=lambda result: (
                result["metrics"]["f1_score"], result["metrics"]["accuracy"]
            ),
        )
        if comparison:
            metrics = {
                "comparison": True,
                "classifiers": classifier_results,
                "best_algorithm": best_result["algorithm"],
                "best_by": "f1_score",
            }
            artifact = {
                "format": "classifier-comparison-v1",
                "models": fitted_models,
                "metadata": fitted_metadata,
                "best_algorithm": best_result["algorithm"],
            }
            params = {}
            metadata = {
                "comparison": True,
                "algorithms": algorithms,
                "best_algorithm": best_result["algorithm"],
                "models": fitted_metadata,
            }
        else:
            result = successful_results[0]
            metrics = result["metrics"]
            params = result["hyperparameters"]
            metadata = fitted_metadata[algorithms[0]]
            artifact = fitted_models[algorithms[0]]

        buffer = BytesIO()
        joblib.dump(artifact, buffer, compress=3)
        artifact_bytes = buffer.getvalue()
        trained_model = TrainedModel(
            job=job,
            name=(
                f"Classifier comparison — {job.dataset.name}"
                if comparison
                else f"{CLASSIFIER_LABELS[job.algorithm]} — {job.dataset.name}"
            )[:255],
            metadata=metadata,
        )
        trained_model.model_file.save(
            f"training-{job.pk}.joblib",
            ContentFile(artifact_bytes),
            save=False,
        )
        artifact_name = trained_model.model_file.name

        with transaction.atomic():
            trained_model.save()
            job.hyperparameters = params
            job.metrics = metrics
            job.status = TrainingJob.Status.COMPLETED
            job.progress = {
                "completed": len(algorithms),
                "total": len(algorithms),
                "current_algorithm": None,
                "stage": "complete",
            }
            failed_count = len(algorithms) - len(fitted_models)
            job.error_message = (
                f"{failed_count} of {len(algorithms)} classifiers failed."
                if failed_count
                else ""
            )
            job.completed_at = timezone.now()
            job.save(
                update_fields=(
                    "hyperparameters",
                    "metrics",
                    "status",
                    "error_message",
                    "progress",
                    "completed_at",
                )
            )
    except TrainingValidationError as error:
        _delete_artifact(trained_model, artifact_name)
        job.status = TrainingJob.Status.FAILED
        job.metrics = {}
        job.error_message = str(error)
        job.progress = {**job.progress, "stage": "failed", "current_algorithm": None}
        job.completed_at = timezone.now()
        job.save(
            update_fields=(
                "status",
                "metrics",
                "error_message",
                "progress",
                "completed_at",
            )
        )
        return {"job_id": job.pk, "status": job.status}
    except Exception:
        logger.exception("Training job %s failed", job.pk)
        _delete_artifact(trained_model, artifact_name)
        job.status = TrainingJob.Status.FAILED
        job.metrics = {}
        job.error_message = (
            "Training failed unexpectedly. Please retry or contact the instructor."
        )
        job.progress = {**job.progress, "stage": "failed", "current_algorithm": None}
        job.completed_at = timezone.now()
        job.save(
            update_fields=(
                "status",
                "metrics",
                "error_message",
                "progress",
                "completed_at",
            )
        )
        return {"job_id": job.pk, "status": job.status}

    return {"job_id": job.pk, "status": job.status}
