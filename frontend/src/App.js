import { useCallback, useEffect, useMemo, useState } from "react";
import "./App.css";
import DatasetVisualizations from "./DatasetVisualizations";
import TrainingPanel from "./TrainingPanel";

const TOKEN_KEY = "medispToken";

function App() {
  const [token, setToken] = useState(localStorage.getItem(TOKEN_KEY) || "");
  const [credentials, setCredentials] = useState({ username: "", password: "" });
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState({ theme: "light", font_size: "medium" });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState({ first_name: "", last_name: "" });
  const [csvFile, setCsvFile] = useState(null);
  const [csvDatasetName, setCsvDatasetName] = useState("");
  const [csvPreview, setCsvPreview] = useState(null);
  const [csvTargetColumn, setCsvTargetColumn] = useState("");
  const [csvIdentifierColumn, setCsvIdentifierColumn] = useState("");
  const [csvPreviewOptions, setCsvPreviewOptions] = useState(null);
  const [csvSuccessMessage, setCsvSuccessMessage] = useState("");
  const [datasets, setDatasets] = useState([]);
  const [datasetPage, setDatasetPage] = useState(null);
  const [selectedDatasetId, setSelectedDatasetId] = useState(null);
  const [isExplorerLoading, setIsExplorerLoading] = useState(false);
  const [visualizationDataset, setVisualizationDataset] = useState(null);
  const [isVisualizationLoading, setIsVisualizationLoading] = useState(false);
  const [visualizationError, setVisualizationError] = useState("");
  const [isCsvLoading, setIsCsvLoading] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [isSavingName, setIsSavingName] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const authHeaders = useMemo(() => {
    if (!token) {
      return {};
    }
    return { Authorization: `Token ${token}` };
  }, [token]);

  const applySessionData = (meData, profileData) => {
    setUser(meData);
    setProfile(profileData);
    setNameDraft({
      first_name: meData.first_name || "",
      last_name: meData.last_name || "",
    });
  };

  const fetchSessionData = async (activeToken) => {
    const headers = { Authorization: `Token ${activeToken}` };

    const [meResponse, profileResponse] = await Promise.all([
      fetch("/api/me/", { headers }),
      fetch("/api/profile/", { headers }),
    ]);

    if (!meResponse.ok || !profileResponse.ok) {
      throw new Error("Session is invalid. Please log in again.");
    }

    const meData = await meResponse.json();
    const profileData = await profileResponse.json();
    applySessionData(meData, profileData);
  };

  const loadDatasets = useCallback(async (page = 1) => {
    setIsExplorerLoading(true);
    setErrorMessage("");
    try {
      const response = await fetch(`/api/ml/datasets/?page=${page}`, {
        headers: authHeaders,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not load your datasets.");
      }
      setDatasets(data.results);
      setDatasetPage(data);
      setSelectedDatasetId(null);
    } catch (error) {
      setErrorMessage(error.message || "Could not load your datasets.");
    } finally {
      setIsExplorerLoading(false);
    }
  }, [authHeaders]);

  const loadDatasetDetails = useCallback(async (datasetId, page = 1) => {
    setIsExplorerLoading(true);
    setErrorMessage("");
    try {
      const response = await fetch(
        `/api/ml/datasets/${datasetId}/?page=${page}`,
        { headers: authHeaders }
      );
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not open this dataset.");
      }
      setDatasetPage(data);
      setSelectedDatasetId(datasetId);
      if (visualizationDataset?.id !== datasetId) {
        setVisualizationDataset(null);
        setIsVisualizationLoading(true);
        setVisualizationError("");
        try {
          const firstResponse = await fetch(
            `/api/ml/datasets/${datasetId}/?page=1&page_size=100`,
            { headers: authHeaders }
          );
          const firstPage = await firstResponse.json();
          if (!firstResponse.ok) {
            throw new Error(firstPage.error || "Could not load chart data.");
          }

          const samples = [...firstPage.results];
          for (let firstPageNumber = 2; firstPageNumber <= firstPage.pages; firstPageNumber += 5) {
            const pageNumbers = Array.from(
              { length: Math.min(5, firstPage.pages - firstPageNumber + 1) },
              (_, index) => firstPageNumber + index
            );
            const pageResponses = await Promise.all(
              pageNumbers.map((pageNumber) => fetch(
                `/api/ml/datasets/${datasetId}/?page=${pageNumber}&page_size=100`,
                { headers: authHeaders }
              ))
            );
            const pageData = await Promise.all(pageResponses.map((pageResponse) => pageResponse.json()));
            const failedPage = pageData.find((pageResult, index) => !pageResponses[index].ok);
            if (failedPage) {
              throw new Error(failedPage.error || "Could not load chart data.");
            }
            pageData.forEach((pageResult) => samples.push(...pageResult.results));
          }

          setVisualizationDataset({
            id: datasetId,
            features: firstPage.features,
            classes: firstPage.classes,
            samples,
          });
        } catch (error) {
          setVisualizationError(error.message || "Could not load chart data.");
        } finally {
          setIsVisualizationLoading(false);
        }
      }
    } catch (error) {
      setErrorMessage(error.message || "Could not open this dataset.");
    } finally {
      setIsExplorerLoading(false);
    }
  }, [authHeaders, visualizationDataset]);

  useEffect(() => {
    if (token) {
      loadDatasets();
    }
  }, [token, loadDatasets]);

  useEffect(() => {
    const bootstrapAuth = async () => {
      if (!token) {
        setUser(null);
        return;
      }

      setIsAuthLoading(true);
      setErrorMessage("");
      try {
        await fetchSessionData(token);
      } catch (error) {
        localStorage.removeItem(TOKEN_KEY);
        setToken("");
        setUser(null);
        setErrorMessage(error.message || "Failed to restore session.");
      } finally {
        setIsAuthLoading(false);
      }
    };

    bootstrapAuth();
  }, [token]);

  const handleCredentialChange = (event) => {
    const { name, value } = event.target;
    setCredentials((current) => ({ ...current, [name]: value }));
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    setIsAuthLoading(true);
    setErrorMessage("");

    try {
      const response = await fetch("/api/login/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Login failed.");
      }

      localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
      setCredentials({ username: "", password: "" });
    } catch (error) {
      setErrorMessage(error.message || "Unable to login.");
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    setIsAuthLoading(true);
    setErrorMessage("");
    try {
      if (token) {
        await fetch("/api/logout/", { method: "POST", headers: authHeaders });
      }
    } finally {
      localStorage.removeItem(TOKEN_KEY);
      setToken("");
      setUser(null);
      setIsSettingsOpen(false);
      setIsAuthLoading(false);
    }
  };

  const handleSaveName = async () => {
    setIsSavingName(true);
    setErrorMessage("");

    try {
      const response = await fetch("/api/me/", {
        method: "PATCH",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          first_name: nameDraft.first_name,
          last_name: nameDraft.last_name,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || "Could not update your name.");
      }

      setUser(data);
      setIsEditingName(false);
    } catch (error) {
      setErrorMessage(error.message || "Could not update your name.");
    } finally {
      setIsSavingName(false);
    }
  };

  const updateProfilePreference = async (partialProfile) => {
    setIsSavingProfile(true);
    setErrorMessage("");

    const previousProfile = { ...profile };
    const nextProfile = { ...profile, ...partialProfile };
    setProfile(nextProfile);

    try {
      const response = await fetch("/api/profile/", {
        method: "PATCH",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(partialProfile),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || "Could not update profile settings.");
      }

      setProfile(data);
    } catch (error) {
      setProfile(previousProfile);
      setErrorMessage(error.message || "Could not update profile settings.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleThemeToggle = () => {
    const nextTheme = profile.theme === "dark" ? "light" : "dark";
    updateProfilePreference({ theme: nextTheme });
  };

  const handleFontSizeToggle = () => {
    const order = ["small", "medium", "large"];
    const currentIndex = order.indexOf(profile.font_size);
    const nextIndex = (currentIndex + 1) % order.length;
    updateProfilePreference({ font_size: order[nextIndex] });
  };

  const handleCloseSettings = () => {
    setIsSettingsOpen(false);
    setIsEditingName(false);
    setNameDraft({
      first_name: user?.first_name || "",
      last_name: user?.last_name || "",
    });
  };

  const handleCsvFileChange = (event) => {
    const file = event.target.files?.[0] || null;
    setCsvFile(file);
    setCsvPreview(null);
    setCsvTargetColumn("");
    setCsvIdentifierColumn("");
    setCsvPreviewOptions(null);
    setCsvSuccessMessage("");
    setErrorMessage("");
    setCsvDatasetName(file ? file.name.replace(/\.[^.]+$/, "") : "");
  };

  const handleCsvPreview = async () => {
    if (!csvFile) {
      return;
    }

    setIsCsvLoading(true);
    setErrorMessage("");
    setCsvSuccessMessage("");
    const formData = new FormData();
    formData.append("file", csvFile);
    if (csvPreviewOptions) {
      formData.append("target_column", csvTargetColumn);
      formData.append("identifier_column", csvIdentifierColumn || "none");
    }

    try {
      const response = await fetch("/api/ml/csv/preview/", {
        method: "POST",
        headers: authHeaders,
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not preview this CSV file.");
      }

      setCsvPreview(data);
      setCsvTargetColumn(data.target_column_name);
      setCsvIdentifierColumn(data.sample_identifier_column || "");
      setCsvPreviewOptions({
        targetColumn: data.target_column_name,
        identifierColumn: data.sample_identifier_column || "",
      });
      if (!csvDatasetName.trim()) {
        setCsvDatasetName(csvFile.name.replace(/\.[^.]+$/, ""));
      }
    } catch (error) {
      setErrorMessage(error.message || "Could not preview this CSV file.");
      setCsvPreview(null);
      setCsvPreviewOptions(null);
    } finally {
      setIsCsvLoading(false);
    }
  };

  const handleCsvImport = async () => {
    if (!csvFile || !csvPreview) {
      return;
    }

    setIsCsvLoading(true);
    setErrorMessage("");
    setCsvSuccessMessage("");
    const formData = new FormData();
    formData.append("file", csvFile);
    formData.append("confirm_import", "true");
    formData.append("dataset_name", csvDatasetName.trim());
    formData.append("target_column", csvTargetColumn);
    formData.append("identifier_column", csvIdentifierColumn || "none");

    try {
      const response = await fetch("/api/ml/csv/import/", {
        method: "POST",
        headers: authHeaders,
        body: formData,
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Could not import this dataset.");
      }

      setCsvSuccessMessage(
        `Imported ${data.dataset.name}: ${data.dataset.sample_count} samples and ${data.dataset.feature_count} input features.`
      );
      setCsvPreview(null);
      setCsvPreviewOptions(null);
      await loadDatasets();
    } catch (error) {
      setErrorMessage(error.message || "Could not import this dataset.");
    } finally {
      setIsCsvLoading(false);
    }
  };

  const isCsvPreviewCurrent =
    csvPreview &&
    csvPreviewOptions &&
    csvTargetColumn === csvPreviewOptions.targetColumn &&
    csvIdentifierColumn === csvPreviewOptions.identifierColumn;

  const formatFileSize = (size) => {
    if (size < 1024) {
      return `${size} bytes`;
    }
    if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  };

  const displayName = [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim();
  const fontScale = profile.font_size === "small" ? "14px" : profile.font_size === "large" ? "18px" : "16px";

  if (!token) {
    return (
      <main className="login-page">
        <section className="login-card">
          <p className="eyebrow">WORKSPACE ACCESS</p>
          <div className="login-brand">
            <img
              src="/labellab-logo.svg"
              alt="LabelLab — Machine Learning Classification Studio"
            />
          </div>
          <h1>Sign in to LabelLab</h1>
          <p>Sign in to access your machine learning workspace.</p>
          <form onSubmit={handleLogin} className="stack-form">
            <input
              type="text"
              name="username"
              value={credentials.username}
              onChange={handleCredentialChange}
              placeholder="Username"
              required
            />
            <input
              type="password"
              name="password"
              value={credentials.password}
              onChange={handleCredentialChange}
              placeholder="Password"
              required
            />
            <button type="submit" disabled={isAuthLoading}>
              {isAuthLoading ? "Signing in..." : "Login"}
            </button>
          </form>
          {errorMessage && <p className="error-text">{errorMessage}</p>}
        </section>
      </main>
    );
  }

  return (
    <main
      className={`app-shell ${profile.theme === "dark" ? "theme-dark" : "theme-light"}`}
      style={{ fontSize: fontScale }}
    >
      <div className="app-inner">
        <header className="topbar">
          <a className="brand" href="#overview" aria-label="LabelLab home">
            <span className="brand-art" aria-hidden="true">
              <img className="brand-logo brand-logo--dark" src="/labellab-logo.svg" alt="" />
              <img className="brand-logo brand-logo--light" src="/labellab-logo-light.svg" alt="" />
              <img className="brand-icon" src="/labellab-icon.svg" alt="" />
            </span>
          </a>
          <nav className="workspace-nav" aria-label="Workspace sections">
            <a href="#dataset-import">Data import</a>
            <a href="#model-training">Training</a>
            <a href="#dataset-explorer">Datasets</a>
          </nav>
          <div className="topbar-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={handleThemeToggle}
              disabled={isSavingProfile}
              title={`Theme: ${profile.theme}`}
              aria-label={`Switch to ${profile.theme === "dark" ? "light" : "dark"} theme`}
            >
              {profile.theme === "dark" ? "◐" : "◑"}
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={handleFontSizeToggle}
              disabled={isSavingProfile}
              title={`Font size: ${profile.font_size}`}
              aria-label={`Font size: ${profile.font_size}`}
            >
              {profile.font_size === "small" ? "A" : profile.font_size === "medium" ? "Aa" : "AAA"}
            </button>
            <span className="account-name">{displayName || user?.username}</span>
            <button className="button-secondary" type="button" onClick={() => setIsSettingsOpen(true)} disabled={isAuthLoading || !user}>
              User Settings
            </button>
            <button className="button-quiet" type="button" onClick={handleLogout} disabled={isAuthLoading}>Logout</button>
          </div>
        </header>

        {isAuthLoading && <p className="status-text">Loading your profile...</p>}
        {isSavingProfile && <p className="status-text">Saving preferences...</p>}
        {errorMessage && <p className="error-text">{errorMessage}</p>}

        <section id="overview" className="ml-workspace" aria-labelledby="machine-learning-title">
          <div className="workspace-heading">
            <div>
              <p className="eyebrow">WORKSPACE / OVERVIEW</p>
            <h1 id="machine-learning-title">Machine Learning</h1>
            <p className="lead-text">
              Import classification data, explore datasets, and train machine learning models.
            </p>
            </div>
            <div className="workspace-context">
              <span className="context-label">SIGNED IN</span>
              <strong>{displayName || user?.username}</strong>
            </div>
          </div>

          <section id="dataset-import" className="workflow-section" aria-labelledby="dataset-import-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">01 / DATA</p>
                <h3 id="dataset-import-title">Import a dataset</h3>
                <p className="muted-text">Preview the CSV, choose the target and identifier columns, then confirm the import.</p>
              </div>
            </div>
            <div className="csv-upload-panel">
              <label className="csv-field">
                Dataset name
                <input
                  type="text"
                  value={csvDatasetName}
                  onChange={(event) => setCsvDatasetName(event.target.value)}
                  placeholder="For example, Tumor measurements"
                  maxLength={255}
                />
              </label>
              <label className="csv-field">
                CSV file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileChange}
                  aria-label="CSV file"
                />
              </label>
              <button
                className="button-primary"
                type="button"
                onClick={handleCsvPreview}
                disabled={!csvFile || isCsvLoading}
              >
                {isCsvLoading ? "Working..." : "Preview CSV"}
              </button>
            </div>

            {csvSuccessMessage && (
              <p className="success-text" role="status">
                {csvSuccessMessage}
              </p>
            )}

            {csvPreview && (
              <div className="csv-preview-panel">
                <div className="csv-summary-grid">
                  <div><span>File</span><strong>{csvPreview.filename}</strong></div>
                  <div><span>File size</span><strong>{formatFileSize(csvPreview.file_size_bytes)}</strong></div>
                  <div><span>Samples</span><strong>{csvPreview.sample_count}</strong></div>
                  <div><span>Input features</span><strong>{csvPreview.feature_count}</strong></div>
                </div>

                <div className="csv-selection-grid">
                  <label className="csv-field">
                    Classification target (y)
                    <select
                      value={csvTargetColumn}
                      onChange={(event) => setCsvTargetColumn(event.target.value)}
                    >
                      {csvPreview.headers.map((header) => (
                        <option key={header} value={header}>{header}</option>
                      ))}
                    </select>
                  </label>
                  <label className="csv-field">
                    Sample identifier (optional)
                    <select
                      value={csvIdentifierColumn}
                      onChange={(event) => setCsvIdentifierColumn(event.target.value)}
                    >
                      <option value="">No identifier column</option>
                      {csvPreview.headers.map((header) => (
                        <option key={header} value={header}>{header}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={handleCsvPreview}
                    disabled={isCsvLoading}
                  >
                    Refresh Preview
                  </button>
                </div>

                <p className="muted-text">
                  X uses: {csvPreview.feature_names.join(", ")}. The target column
                  “{csvPreview.target_column_name}” is stored separately as y.
                  {csvPreview.sample_identifier_column && (
                    <> Identifier: {csvPreview.sample_identifier_column}.</>
                  )}
                </p>
                <div className="csv-classes">
                  <strong>Classes</strong>
                  {csvPreview.classes.map((className) => (
                    <span className="class-chip" key={className}>{className}</span>
                  ))}
                </div>

                {!isCsvPreviewCurrent && (
                  <p className="status-text" role="status">
                    Refresh the preview after changing the target or identifier before confirming.
                  </p>
                )}

                <div className="csv-table-wrap">
                  <table className="csv-preview-table">
                    <thead>
                      <tr>
                        {csvPreview.sample_identifier_column && (
                          <th>{csvPreview.sample_identifier_column}</th>
                        )}
                        {csvPreview.feature_names.map((featureName) => (
                          <th className="numeric-cell" key={featureName}>{featureName} (X)</th>
                        ))}
                        <th>{csvPreview.target_column_name} (y)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {csvPreview.preview_rows.map((row, rowIndex) => (
                        <tr key={`${row.sample_identifier || "sample"}-${rowIndex}`}>
                          {csvPreview.sample_identifier_column && (
                            <td>{row.sample_identifier || "—"}</td>
                          )}
                          {row.feature_values.map((value, valueIndex) => (
                            <td className="numeric-cell" key={`${rowIndex}-${valueIndex}`}>
                              {value === null ? "—" : value}
                            </td>
                          ))}
                          <td>{row.class_label || "Unlabeled"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="actions-row">
                  <button
                    className="button-primary"
                    type="button"
                    onClick={handleCsvImport}
                    disabled={!isCsvPreviewCurrent || !csvDatasetName.trim() || isCsvLoading}
                  >
                    {isCsvLoading ? "Importing..." : "Confirm Import"}
                  </button>
                </div>
              </div>
            )}
          </section>

            <TrainingPanel datasets={datasets} token={token} />

            <section id="dataset-explorer" className="dataset-explorer" aria-labelledby="dataset-explorer-title">
              <div className="dataset-explorer-heading">
                <div>
                  <p className="eyebrow">03 / DATA</p>
                  <h3 id="dataset-explorer-title">Your datasets</h3>
                  <p className="muted-text">
                    Browse imported data and inspect its input values and class labels.
                  </p>
                </div>
                {selectedDatasetId !== null && (
                  <button className="button-secondary" type="button" onClick={() => loadDatasets()}>
                    Back to datasets
                  </button>
                )}
              </div>

              {isExplorerLoading && <p className="status-text">Loading datasets...</p>}

              {selectedDatasetId === null && !isExplorerLoading && (
                datasets.length === 0 ? (
                  <p className="muted-text">No datasets yet. Preview and import a CSV to get started.</p>
                ) : (
                  <>
                    <div className="dataset-list table-scroll">
                      <table className="dataset-table">
                        <thead>
                          <tr>
                            <th>Dataset</th>
                            <th className="numeric-cell">Samples</th>
                            <th className="numeric-cell">Features</th>
                            <th>Target</th>
                            <th><span className="visually-hidden">Actions</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {datasets.map((dataset) => (
                            <tr key={dataset.id}>
                              <th scope="row">
                                <span className="dataset-name">{dataset.name}</span>
                                <span className="dataset-subtitle">Imported dataset</span>
                              </th>
                              <td className="numeric-cell">{dataset.sample_count.toLocaleString()}</td>
                              <td className="numeric-cell">{dataset.feature_count.toLocaleString()}</td>
                              <td>{dataset.target_column_name || "—"}</td>
                              <td className="table-action-cell">
                                <button className="button-secondary" type="button" onClick={() => loadDatasetDetails(dataset.id)}>
                                  Explore
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {datasetPage?.pages > 1 && (
                      <div className="dataset-pagination">
                        <button
                          type="button"
                          disabled={!datasetPage.previous || isExplorerLoading}
                          onClick={() => loadDatasets(datasetPage.previous)}
                        >Previous datasets</button>
                        <span>Page {datasetPage.page} of {datasetPage.pages}</span>
                        <button
                          type="button"
                          disabled={!datasetPage.next || isExplorerLoading}
                          onClick={() => loadDatasets(datasetPage.next)}
                        >Next datasets</button>
                      </div>
                    )}
                  </>
                )
              )}

              {selectedDatasetId !== null && datasetPage && (
                <div className="dataset-detail">
                  <div className="dataset-detail-heading">
                    <div>
                      <p className="eyebrow">DATASET / DETAIL</p>
                      <h4>{datasetPage.name}</h4>
                      {datasetPage.description && <p className="muted-text">{datasetPage.description}</p>}
                    </div>
                    <div className="dataset-facts">
                      <div><span>Samples</span><strong className="numeric-cell">{datasetPage.count.toLocaleString()}</strong></div>
                      <div><span>Features</span><strong className="numeric-cell">{datasetPage.features.length.toLocaleString()}</strong></div>
                      <div><span>Target</span><strong>{datasetPage.target_column_name || "Class"}</strong></div>
                    </div>
                  </div>
                  <div className="csv-classes">
                    <strong>Classes (y)</strong>
                    {datasetPage.classes.map((className) => (
                      <span className="class-chip" key={className}>{className}</span>
                    ))}
                    {datasetPage.classes.length === 0 && <span className="muted-text">No classes yet</span>}
                  </div>
                  <div className="csv-table-wrap">
                    <table className="csv-preview-table">
                      <thead>
                        <tr>
                          {datasetPage.metadata.sample_identifier_column && (
                            <th>{datasetPage.metadata.sample_identifier_column}</th>
                          )}
                          {datasetPage.features.map((feature) => (
                            <th className="numeric-cell" key={feature.position}>{feature.name} (X)</th>
                          ))}
                  <th>{datasetPage.target_column_name || "Class"} (y)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {datasetPage.results.map((sample) => (
                          <tr key={sample.id}>
                            {datasetPage.metadata.sample_identifier_column && (
                              <td>{sample.sample_identifier || "—"}</td>
                            )}
                            {datasetPage.features.map((feature) => {
                              const value = sample.feature_values[feature.position];
                              return (
                                <td className="numeric-cell" key={feature.position}>
                                  {value === null || value === undefined || value === "" ? "—" : value}
                                </td>
                              );
                            })}
                            <td>{sample.class_label || "Unlabeled"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {datasetPage.count === 0 && (
                    <p className="muted-text">This dataset has no samples yet.</p>
                  )}
                  <div className="dataset-visualizations">
                    {visualizationError ? (
                      <p className="error-text">{visualizationError}</p>
                    ) : (
                      <DatasetVisualizations
                        features={datasetPage.features}
                        samples={visualizationDataset?.id === selectedDatasetId
                          ? visualizationDataset.samples
                          : []}
                        classes={visualizationDataset?.id === selectedDatasetId
                          ? visualizationDataset.classes
                          : datasetPage.classes}
                        isLoading={isVisualizationLoading}
                      />
                    )}
                  </div>
                  <div className="dataset-pagination">
                    <button
                      type="button"
                      disabled={!datasetPage.previous || isExplorerLoading}
                      onClick={() => loadDatasetDetails(selectedDatasetId, datasetPage.previous)}
                    >Previous samples</button>
                    <span>Page {datasetPage.page} of {datasetPage.pages}</span>
                    <button
                      type="button"
                      disabled={!datasetPage.next || isExplorerLoading}
                      onClick={() => loadDatasetDetails(selectedDatasetId, datasetPage.next)}
                    >Next samples</button>
                  </div>
                </div>
              )}
            </section>
        </section>
      </div>

      {isSettingsOpen && user && (
        <div className="modal-overlay" onClick={handleCloseSettings}>
          <section
            className="settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="settings-heading">
              <div>
                <p className="eyebrow">ACCOUNT</p>
                <h2 id="settings-title">User Settings</h2>
              </div>
              <button
                className="icon-btn"
                type="button"
                aria-label="Close settings"
                onClick={handleCloseSettings}
              >×</button>
            </div>

            <h3>User Information</h3>
            <p className="muted-text">Username: {user.username}</p>
            <p className="muted-text">Email: {user.email || "(not set)"}</p>
            <p className="muted-text">Last login: {user.last_login || "No previous login recorded"}</p>

            <div className="name-block">
              {!isEditingName ? (
                <button type="button" className="name-display" onClick={() => setIsEditingName(true)}>
                  <span>{displayName || "Add first and last name"}</span>
                  <span className="name-display-icon" aria-hidden="true">Edit</span>
                </button>
              ) : (
                <div className="stack-form">
                  <label>
                    First name
                    <input
                      type="text"
                      name="first_name"
                      value={nameDraft.first_name}
                      onChange={(event) => setNameDraft((current) => ({ ...current, first_name: event.target.value }))}
                    />
                  </label>
                  <label>
                    Last name
                    <input
                      type="text"
                      name="last_name"
                      value={nameDraft.last_name}
                      onChange={(event) => setNameDraft((current) => ({ ...current, last_name: event.target.value }))}
                    />
                  </label>
                  <div className="actions-row">
                    <button type="button" onClick={() => setIsEditingName(false)} disabled={isSavingName}>Cancel</button>
                    <button type="button" onClick={handleSaveName} disabled={isSavingName}>
                      {isSavingName ? "Saving..." : "Save Name"}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="actions-row">
              <button className="button-secondary" type="button" onClick={handleCloseSettings}>Close</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

export default App;
