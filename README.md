# LabelLab

An authenticated Django + React Machine Learning Classification Studio for importing, exploring, visualizing, and training models on tabular datasets.

## What this app does

- Login with username/password
- Keep authenticated state using DRF token auth
- Import classification datasets from CSV files after login
- Explore owned datasets and visualize numeric features
- Train and compare one or several of 11 classifiers per session: Random Forest, Decision Tree, Logistic Regression, RBF SVM, K-Nearest Neighbors, Extra Trees, Gaussian Naive Bayes, Linear SVM, Gradient Boosting, Histogram Gradient Boosting, and Linear Discriminant Analysis
- Compare the selected classifiers on the same stratified train/test split, review per-model metrics, and download the fitted models as a Joblib bundle
- Track classifier-by-classifier training progress in the app
- Open **User Settings** from the top-right area
- View user info (`username`, `email`, `last_login`)
- Edit `first_name` / `last_name`
- Toggle theme and font size from the main page (auto-saved)

## Tech stack

- Backend: Django, Django REST Framework, token authentication, Celery, scikit-learn, joblib
- Frontend: React (CRA), local CSS styling
- Database: SQLite; Redis queues training jobs

## Project structure

- `backend/`: Django + DRF API
- `backend/image_api/`: authentication and user profile APIs retained from the course project
- `backend/ml/`: datasets, CSV import, exploration, and model training
- `frontend/`: React app
- `Day_5.md` and `Day_6.md`: course lesson notes. Day 5 describes the original combined checkpoint; this personal app runs the ML workspace only.

## API endpoints

- `GET /api/health/` -> `{"status": "ok"}`
- `POST /api/login/` -> returns auth token
- `POST /api/logout/` -> invalidates current token
- `GET /api/me/` -> current authenticated user
- `PATCH /api/me/` -> updates only `first_name` and `last_name`
- `GET /api/profile/` -> current user's profile preferences
- `PATCH /api/profile/` -> updates `theme` and `font_size`
- `POST /api/ml/csv/preview/` and `POST /api/ml/csv/import/` -> preview and confirm dataset imports
- `GET /api/ml/datasets/` -> list datasets owned by the authenticated user
- `POST /api/ml/training-jobs/` -> queue classification training
- `POST /api/ml/training-jobs/clear/` -> hide jobs from history without deleting their records

## One-time local setup

### Backend

```bash
cd backend
pip install -r requirements.txt
python manage.py migrate
pre-commit install
```

Use the existing backend environment from the earlier lessons. For example, if you need to activate it manually, use `source ~/.venvs/medisp-image-lab/bin/activate`.

`pre-commit` is installed as part of `backend/requirements.txt`, so a fresh machine just needs the existing virtualenv + `pip install -r requirements.txt` step before installing the hooks.

For this project, `pre-commit` runs on the host machine in the backend environment, not inside Docker.

### Frontend

```bash
cd frontend
npm install
```

## Run locally (without Docker)

### Backend

```bash
cd backend
python manage.py runserver
```

### Frontend

```bash
cd frontend
npm start
```

## Machine Learning features

After sign-in, the app opens directly to the Machine Learning workspace. It supports confirmed CSV imports, an owner-scoped Dataset Explorer, numeric feature charts, and asynchronous classification training with 11 scikit-learn classifiers. Authentication and user preferences protect and personalize the workspace.

### Available classifiers

| Classifier | Training identifier |
| --- | --- |
| Random Forest | `random_forest` |
| Decision Tree | `decision_tree` |
| Logistic Regression | `logistic_regression` |
| SVM (RBF) | `svm_rbf` |
| K-Nearest Neighbors | `knn` |
| Extra Trees | `extra_trees` |
| Gaussian Naive Bayes | `gaussian_nb` |
| Linear SVM | `linear_svm` |
| Gradient Boosting | `gradient_boosting` |
| Histogram Gradient Boosting | `hist_gradient_boosting` |
| Linear Discriminant Analysis | `linear_discriminant_analysis` |

### Comparing classifier results

Choose classifiers from the **Classifiers** menu before starting a training job. Its **Select all classifiers** action selects all 11 options and changes to **Clear selection** when they are all selected. At least one classifier must be selected to start training.

The comparison table reports accuracy, precision, recall, and F1 score for each classifier on the same held-out split. The app marks the highest F1 result and lets you inspect that classifier's confusion matrix. If one classifier fails, the other selected classifiers still run.

For a comparison, the downloaded `.joblib` file is a dictionary with `format`, `models`, `metadata`, and `best_algorithm` keys. For example, `joblib.load("training-1.joblib")["models"]["random_forest"]` returns the fitted Random Forest pipeline. A single-classifier download remains the pipeline itself.

## Useful commands

```bash
python manage.py test
coverage run manage.py test
coverage report
pre-commit install
pre-commit run --all-files
docker compose up --build
docker compose down
make
make install
make build
make run
make test
make lint
```

`make` shows the available targets. `make install` installs backend dependencies, installs the frontend packages, and sets up the `pre-commit` hooks using the existing backend environment.

With Docker Compose, open the frontend at <http://localhost:3001>. The host port is 3001 so the app can run alongside another development server using port 3000.
