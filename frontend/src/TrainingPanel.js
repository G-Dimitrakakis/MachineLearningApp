import { useCallback, useEffect, useMemo, useState } from "react";

const POLL_INTERVAL_MS = 2000;
const TERMINAL_STATUSES = new Set(["COMPLETED", "FAILED"]);
const CLASSIFIERS = [
  { value: "random_forest", label: "Random Forest" },
  { value: "decision_tree", label: "Decision Tree" },
  { value: "logistic_regression", label: "Logistic Regression" },
  { value: "svm_rbf", label: "SVM (RBF)" },
  { value: "knn", label: "K-Nearest Neighbors" },
  { value: "extra_trees", label: "Extra Trees" },
  { value: "gaussian_nb", label: "Gaussian Naive Bayes" },
  { value: "linear_svm", label: "Linear SVM" },
  { value: "gradient_boosting", label: "Gradient Boosting" },
  { value: "hist_gradient_boosting", label: "Histogram Gradient Boosting" },
  { value: "linear_discriminant_analysis", label: "Linear Discriminant Analysis" },
];
const CLASSIFIER_LABELS = Object.fromEntries(
  CLASSIFIERS.map(({ value, label }) => [value, label])
);

function metricValue(value) {
  return value !== null && value !== undefined && Number.isFinite(Number(value))
    ? Number(value).toFixed(3)
    : "—";
}

function upsertJob(jobs, job) {
  if (!job) {
    return jobs;
  }
  if (job.is_hidden) {
    return jobs.filter((item) => item.id !== job.id);
  }
  return [job, ...jobs.filter((item) => item.id !== job.id)];
}

function TrainingPanel({ datasets, token }) {
  const [trainingDatasets, setTrainingDatasets] = useState(datasets);
  const [datasetId, setDatasetId] = useState("");
  const [algorithms, setAlgorithms] = useState(["random_forest"]);
  const [detailsAlgorithm, setDetailsAlgorithm] = useState("");
  const [jobs, setJobs] = useState([]);
  const [isHistoryMinimized, setIsHistoryMinimized] = useState(false);
  const [isClearingHistory, setIsClearingHistory] = useState(false);
  const [historyNotice, setHistoryNotice] = useState("");
  const [activeJob, setActiveJob] = useState(null);
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [isLoadingDatasets, setIsLoadingDatasets] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState("");

  const authHeaders = useMemo(
    () => (token ? { Authorization: `Token ${token}` } : {}),
    [token]
  );

  useEffect(() => {
    let cancelled = false;
    const loadAllDatasets = async () => {
      setIsLoadingDatasets(true);
      try {
        const firstResponse = await fetch("/api/ml/datasets/?page=1&page_size=100", {
          headers: authHeaders,
        });
        const firstPage = await firstResponse.json();
        if (!firstResponse.ok) {
          throw new Error(firstPage.error || "Could not load imported datasets.");
        }

        const pageNumbers = Array.from(
          { length: Math.max(0, (firstPage.pages || 1) - 1) },
          (_, index) => index + 2
        );
        const otherResponses = await Promise.all(
          pageNumbers.map((page) => fetch(`/api/ml/datasets/?page=${page}&page_size=100`, {
            headers: authHeaders,
          }))
        );
        const otherPages = await Promise.all(otherResponses.map((response) => response.json()));
        const failedPage = otherPages.find((page, index) => !otherResponses[index].ok);
        if (failedPage) {
          throw new Error(failedPage.error || "Could not load imported datasets.");
        }
        if (!cancelled) {
          setTrainingDatasets([
            ...(firstPage.results || []),
            ...otherPages.flatMap((page) => page.results || []),
          ]);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError.message || "Could not load imported datasets.");
        }
      } finally {
        if (!cancelled) {
          setIsLoadingDatasets(false);
        }
      }
    };

    if (token) {
      loadAllDatasets();
    }
    return () => {
      cancelled = true;
    };
  }, [authHeaders, datasets, token]);

  useEffect(() => {
    if (!datasetId && trainingDatasets.length > 0) {
      setDatasetId(String(trainingDatasets[0].id));
    }
  }, [datasetId, trainingDatasets]);

  useEffect(() => {
    let cancelled = false;
    const loadJobs = async () => {
      setIsLoadingJobs(true);
      setError("");
      try {
        const response = await fetch("/api/ml/training-jobs/", {
          headers: authHeaders,
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Could not load previous training jobs.");
        }
        if (!cancelled) {
          setJobs(data.results || []);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError.message || "Could not load previous training jobs.");
        }
      } finally {
        if (!cancelled) {
          setIsLoadingJobs(false);
        }
      }
    };

    if (token) {
      loadJobs();
    }
    return () => {
      cancelled = true;
    };
  }, [authHeaders, token]);

  const refreshJob = useCallback(async (jobId) => {
    const response = await fetch(`/api/ml/training-jobs/${jobId}/`, {
      headers: authHeaders,
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Could not refresh this training job.");
    }
    return data;
  }, [authHeaders]);

  useEffect(() => {
    if (!activeJob || TERMINAL_STATUSES.has(activeJob.status) || !token) {
      return undefined;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const updatedJob = await refreshJob(activeJob.id);
        if (!cancelled) {
          setActiveJob(updatedJob);
          setJobs((current) => upsertJob(current, updatedJob));
          setError("");
        }
      } catch (pollError) {
        if (!cancelled) {
          setError(pollError.message || "Could not refresh the training status.");
        }
      }
    };

    const intervalId = setInterval(poll, POLL_INTERVAL_MS);
    poll();
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [activeJob?.id, activeJob?.status, refreshJob, token]);

  const handleStartTraining = async () => {
    if (!datasetId) {
      return;
    }
    setIsStarting(true);
    setError("");
    try {
      const response = await fetch("/api/ml/training-jobs/", {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          dataset_id: Number(datasetId),
          ...(algorithms.length > 1 ? { algorithms } : { algorithm: algorithms[0] }),
        }),
      });
      const data = await response.json();
      if (data.job) {
        setActiveJob(data.job);
        setJobs((current) => upsertJob(current, data.job));
      }
      if (!response.ok) {
        throw new Error(data.error || "Could not start model training.");
      }
      setActiveJob(data);
      setJobs((current) => upsertJob(current, data));
    } catch (startError) {
      setError(startError.message || "Could not start model training.");
    } finally {
      setIsStarting(false);
    }
  };

  const handleOpenJob = async (jobId) => {
    setError("");
    try {
      const job = await refreshJob(jobId);
      setActiveJob(job);
      setJobs((current) => upsertJob(current, job));
    } catch (openError) {
      setError(openError.message || "Could not open this training job.");
    }
  };

  const handleClearHistory = async () => {
    setIsClearingHistory(true);
    setError("");
    setHistoryNotice("");
    try {
      const response = await fetch("/api/ml/training-jobs/clear/", {
        method: "POST",
        headers: authHeaders,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not clear the training history list.");
      }
      setJobs([]);
      setHistoryNotice(
        `${data.hidden_count} training ${data.hidden_count === 1 ? "job was" : "jobs were"} hidden. The records remain saved.`
      );
    } catch (clearError) {
      setError(clearError.message || "Could not clear the training history list.");
    } finally {
      setIsClearingHistory(false);
    }
  };

  const handleDownload = async () => {
    if (!activeJob?.trained_model?.download_url) {
      return;
    }
    setIsDownloading(true);
    setError("");
    try {
      const response = await fetch(activeJob.trained_model.download_url, {
        headers: authHeaders,
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Could not download this model.");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `trained-model-${activeJob.id}.joblib`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (downloadError) {
      setError(downloadError.message || "Could not download this model.");
    } finally {
      setIsDownloading(false);
    }
  };

  const metrics = activeJob?.metrics || {};
  const comparisonResults = metrics.classifiers || [];
  const isComparison = Boolean(metrics.comparison || (activeJob?.algorithms || []).length > 1);
  const completedResults = comparisonResults.filter((result) => result.status === "COMPLETED");
  const selectedResult = completedResults.find((result) => result.algorithm === detailsAlgorithm)
    || completedResults.find((result) => result.algorithm === metrics.best_algorithm)
    || completedResults[0];
  const detailMetrics = isComparison ? (selectedResult?.metrics || {}) : metrics;
  const classes = detailMetrics.class_names || [];
  const matrix = detailMetrics.confusion_matrix || [];
  const jobAlgorithms = activeJob?.algorithms || [activeJob?.algorithm].filter(Boolean);
  const jobAlgorithmLabels = jobAlgorithms.map((value) => CLASSIFIER_LABELS[value] || value);
  const progress = activeJob?.progress || {};
  const progressTotal = Math.max(1, Number(progress.total) || jobAlgorithms.length);
  const progressCompleted = activeJob?.status === "COMPLETED"
    ? progressTotal
    : Math.min(progressTotal, Number(progress.completed) || 0);
  const progressPercent = activeJob?.status === "COMPLETED"
    ? 100
    : progress.stage === "saving"
      ? 95
      : Math.round((progressCompleted / progressTotal) * 100);
  const currentAlgorithmLabel = CLASSIFIER_LABELS[progress.current_algorithm]
    || progress.current_algorithm;
  const progressMessage = activeJob?.status === "COMPLETED"
    ? "Training complete."
    : progress.stage === "saving"
      ? "Saving trained model..."
      : currentAlgorithmLabel
        ? `Training ${currentAlgorithmLabel} (${Math.min(progressCompleted + 1, progressTotal)} of ${progressTotal}).`
        : "Waiting for a training worker...";
  const showProgress = ["PENDING", "RUNNING", "COMPLETED"].includes(activeJob?.status);

  const toggleAlgorithm = (value) => {
    setAlgorithms((current) => current.includes(value)
      ? current.filter((algorithmValue) => algorithmValue !== value)
      : [...current, value]);
  };
  const allClassifiersSelected = algorithms.length === CLASSIFIERS.length;
  const handleSelectAllClassifiers = () => {
    setAlgorithms(allClassifiersSelected
      ? []
      : CLASSIFIERS.map((classifier) => classifier.value));
  };

  return (
    <section id="model-training" className="training-panel" aria-labelledby="training-panel-title">
      <div className="training-panel-heading">
        <div>
          <p className="eyebrow">02 / MODELING</p>
          <h3 id="training-panel-title">Train and compare classifiers</h3>
          <p className="muted-text">
            Training runs in a Celery worker. Missing numeric values are imputed;
            linear and distance-based classifiers also scale input features.
          </p>
        </div>
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}

      <div className="training-controls">
        <label className="csv-field">
          Dataset
          <select
            aria-label="Training dataset"
            value={datasetId}
            onChange={(event) => setDatasetId(event.target.value)}
            disabled={trainingDatasets.length === 0 || isLoadingDatasets || isStarting}
          >
            <option value="">Select an imported dataset</option>
            {trainingDatasets.map((dataset) => (
              <option key={dataset.id} value={dataset.id}>{dataset.name}</option>
            ))}
          </select>
        </label>
        <details className="training-classifier-picker" aria-disabled={isStarting}>
          <summary>Classifiers</summary>
          <div className="training-classifier-menu">
            <button
              className="classifier-select-all"
              type="button"
              onClick={handleSelectAllClassifiers}
              disabled={isStarting}
              aria-pressed={allClassifiersSelected}
            >
              <span>{allClassifiersSelected ? "Clear selection" : "Select all classifiers"}</span>
              <span className="classifier-selection-count" aria-hidden="true">
                {algorithms.length}/{CLASSIFIERS.length}
              </span>
            </button>
            <fieldset className="training-classifier-options" disabled={isStarting}>
              {CLASSIFIERS.map((classifier) => (
                <label key={classifier.value}>
                  <input
                    type="checkbox"
                    aria-label={classifier.label}
                    checked={algorithms.includes(classifier.value)}
                    onChange={() => toggleAlgorithm(classifier.value)}
                  />
                  {classifier.label}
                </label>
              ))}
            </fieldset>
          </div>
        </details>
        <button
          className="training-launch-button"
          type="button"
          onClick={handleStartTraining}
          disabled={!datasetId || trainingDatasets.length === 0 || algorithms.length === 0 || isStarting}
        >
          {isStarting ? "Starting training..." : "Start training"}
        </button>
      </div>

      {isLoadingDatasets ? (
        <p className="status-text">Loading imported datasets...</p>
      ) : trainingDatasets.length === 0 ? (
        <p className="muted-text">Import a dataset before starting training.</p>
      ) : null}

      {activeJob && (
        <article className="training-result-card" aria-live="polite">
          <div className="training-result-heading">
            <div>
              <h4>Training job #{activeJob.id}</h4>
              <p className="muted-text">
                {activeJob.dataset_name} · {jobAlgorithmLabels.join(", ")}
              </p>
            </div>
            <span className={`training-status training-status-${activeJob.status?.toLowerCase()}`}>
              {activeJob.status}
            </span>
          </div>

          {activeJob.status === "PENDING" && (
            <p className="status-text" role="status">Waiting for a training worker...</p>
          )}
          {activeJob.status === "RUNNING" && (
            <p className="status-text" role="status">Training is running...</p>
          )}
          {activeJob.status === "FAILED" && (
            <p className="error-text" role="alert">
              {activeJob.error_message || "Training failed. Try again with a valid dataset."}
            </p>
          )}

          {showProgress && (
            <div className="training-progress">
              <div className="training-progress-heading">
                <strong>Training progress</strong>
                <span>{progressCompleted} of {progressTotal} classifiers complete</span>
              </div>
              <div
                className="training-progress-track"
                role="progressbar"
                aria-label="Training progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPercent}
                aria-valuetext={`${progressPercent} percent. ${progressMessage}`}
              >
                <div
                  className="training-progress-fill"
                  style={{ width: `${progressPercent}%` }}
                />
                {activeJob.status === "RUNNING" && progress.stage === "training" && (
                  <div
                    className="training-progress-active"
                    style={{
                      left: `${progressPercent}%`,
                      width: `${100 / progressTotal}%`,
                    }}
                  />
                )}
              </div>
              <p className="muted-text">{progressMessage}</p>
            </div>
          )}

          {isComparison && comparisonResults.length > 0 && (
            <div className="training-comparison-results">
              <h5>Classifier comparison</h5>
              <p className="muted-text">
                All classifiers use the same stratified train/test split. The best result is ranked by F1 score.
              </p>
              <div className="training-confusion-wrap">
                <table className="training-confusion-table">
                  <thead>
                    <tr>
                      <th>Classifier</th>
                      <th>Status</th>
                      <th>Accuracy</th>
                      <th>Precision</th>
                      <th>Recall</th>
                      <th>F1 score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonResults.map((result) => (
                      <tr
                        key={result.algorithm}
                        data-best={result.algorithm === metrics.best_algorithm || undefined}
                      >
                        <th scope="row">
                          {result.algorithm_label || CLASSIFIER_LABELS[result.algorithm] || result.algorithm}
                          {result.algorithm === metrics.best_algorithm && (
                            <span className="best-indicator">Best F1</span>
                          )}
                        </th>
                        <td>
                          <span className={`training-status training-status-${result.status?.toLowerCase()}`}>
                            {result.status}
                          </span>
                        </td>
                        <td className="numeric-cell">{metricValue(result.metrics?.accuracy)}</td>
                        <td className="numeric-cell">{metricValue(result.metrics?.precision)}</td>
                        <td className="numeric-cell">{metricValue(result.metrics?.recall)}</td>
                        <td className="numeric-cell">{metricValue(result.metrics?.f1_score)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {comparisonResults.some((result) => result.status === "FAILED") && (
                <ul className="muted-text">
                  {comparisonResults.filter((result) => result.status === "FAILED").map((result) => (
                    <li key={result.algorithm}>
                      {result.algorithm_label || result.algorithm}: {result.error_message}
                    </li>
                  ))}
                </ul>
              )}
              {completedResults.length > 0 && (
                <label className="csv-field">
                  Detailed metrics
                  <select
                    aria-label="Classifier details"
                    value={selectedResult?.algorithm || ""}
                    onChange={(event) => setDetailsAlgorithm(event.target.value)}
                  >
                    {completedResults.map((result) => (
                      <option key={result.algorithm} value={result.algorithm}>
                        {result.algorithm_label || result.algorithm}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          {activeJob.status === "COMPLETED" && !isComparison && (
            <>
              <div className="training-metric-grid">
                <div><span>Accuracy</span><strong>{metricValue(metrics.accuracy)}</strong></div>
                <div><span>Precision</span><strong>{metricValue(metrics.precision)}</strong></div>
                <div><span>Recall</span><strong>{metricValue(metrics.recall)}</strong></div>
                <div><span>F1 score</span><strong>{metricValue(metrics.f1_score)}</strong></div>
              </div>
              <p className="muted-text">
                {metrics.averaging === "binary"
                  ? `Binary metrics · positive class: ${metrics.positive_class}`
                  : "Macro-averaged metrics"}
                {metrics.training_sample_count !== undefined && (
                  <> · {metrics.training_sample_count} training / {metrics.test_sample_count} test samples</>
                )}
              </p>

              {classes.length > 0 && matrix.length > 0 && (
                <div className="training-confusion-wrap">
                  <h5>Confusion matrix</h5>
                  <table className="training-confusion-table">
                    <thead>
                      <tr>
                        <th>Actual / predicted</th>
                        {classes.map((className) => <th key={className}>{className}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {classes.map((className, rowIndex) => (
                        <tr key={className}>
                          <th scope="row">{className}</th>
                          {classes.map((predictedClass, columnIndex) => (
                            <td key={predictedClass}>
                              {matrix[rowIndex]?.[columnIndex] ?? 0}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

            </>
          )}

          {activeJob.status === "COMPLETED" && isComparison && selectedResult && (
            <div className="training-result-detail">
              <h5>{selectedResult.algorithm_label} metrics</h5>
              <p className="muted-text">
                {detailMetrics.averaging === "binary"
                  ? `Binary metrics · positive class: ${detailMetrics.positive_class}`
                  : "Macro-averaged metrics"}
                {detailMetrics.training_sample_count !== undefined && (
                  <> · {detailMetrics.training_sample_count} training / {detailMetrics.test_sample_count} test samples</>
                )}
              </p>
              {classes.length > 0 && matrix.length > 0 && (
                <div className="training-confusion-wrap">
                  <h5>Confusion matrix</h5>
                  <table className="training-confusion-table">
                    <thead>
                      <tr><th>Actual / predicted</th>{classes.map((name) => <th key={name}>{name}</th>)}</tr>
                    </thead>
                    <tbody>
                      {classes.map((name, rowIndex) => (
                        <tr key={name}>
                          <th scope="row">{name}</th>
                          {classes.map((predicted, columnIndex) => (
                            <td key={predicted}>{matrix[rowIndex]?.[columnIndex] ?? 0}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeJob.status === "COMPLETED" && activeJob.trained_model && (
            <div className="training-model-download">
              <div>
                <strong>{activeJob.trained_model.name}</strong>
                <p className="muted-text">
                  {isComparison ? "Saved classifier bundle (.joblib)" : "Saved trained model (.joblib)"}
                </p>
              </div>
                  <button className="button-secondary" type="button" onClick={handleDownload} disabled={isDownloading}>
                {isDownloading
                  ? "Preparing download..."
                  : isComparison
                    ? "Download model bundle"
                    : "Download model"}
              </button>
            </div>
          )}
        </article>
      )}

      <div className="training-history">
        <div className="training-history-heading">
          <h4>Previous training jobs</h4>
          <div className="training-history-actions">
            <button
              className="button-quiet"
              type="button"
              aria-expanded={!isHistoryMinimized}
              aria-controls="training-history-list"
              onClick={() => setIsHistoryMinimized((minimized) => !minimized)}
            >
              {isHistoryMinimized ? "Show history" : "Minimize"}
            </button>
            <button
              className="button-quiet"
              type="button"
              onClick={handleClearHistory}
              disabled={isClearingHistory || isLoadingJobs || jobs.length === 0}
            >
              {isClearingHistory ? "Clearing..." : "Clear history"}
            </button>
          </div>
        </div>
        <p className="muted-text">Clearing hides jobs from this list; saved records are kept.</p>
        {historyNotice && <p className="success-text" role="status">{historyNotice}</p>}
        <div id="training-history-list" hidden={isHistoryMinimized}>
          {isLoadingJobs ? (
            <p className="status-text">Loading training history...</p>
          ) : jobs.length === 0 ? (
            <p className="muted-text">No visible training jobs.</p>
          ) : (
            <div className="training-job-list">
              {jobs.map((job) => (
                <article className="training-job-row" key={job.id}>
                  <div>
                    <strong>{job.dataset_name}</strong>
                    <span className="muted-text">Job #{job.id} · {job.status}</span>
                  </div>
                    <button className="button-secondary" type="button" onClick={() => handleOpenJob(job.id)}>
                    View job
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default TrainingPanel;
