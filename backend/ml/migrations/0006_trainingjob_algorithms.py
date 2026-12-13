from django.db import migrations, models


def populate_algorithms(apps, schema_editor):
    TrainingJob = apps.get_model("ml", "TrainingJob")
    for job in TrainingJob.objects.all().iterator():
        job.algorithms = [job.algorithm]
        job.save(update_fields=("algorithms",))


class Migration(migrations.Migration):
    dependencies = [("ml", "0005_trainingjob_trainedmodel")]

    operations = [
        migrations.AddField(
            model_name="trainingjob",
            name="algorithms",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.RunPython(populate_algorithms, migrations.RunPython.noop),
    ]
