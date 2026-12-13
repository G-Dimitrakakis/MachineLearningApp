"""Classifier registry and validation for bounded training options."""

import math


class TrainingValidationError(ValueError):
    """A dataset or training option cannot produce a valid model."""


CLASSIFIER_LABELS = {
    "random_forest": "Random Forest",
    "decision_tree": "Decision Tree",
    "logistic_regression": "Logistic Regression",
    "svm_rbf": "SVM (RBF)",
    "knn": "K-Nearest Neighbors",
    "extra_trees": "Extra Trees",
    "gaussian_nb": "Gaussian Naive Bayes",
    "linear_svm": "Linear SVM",
    "gradient_boosting": "Gradient Boosting",
    "hist_gradient_boosting": "Histogram Gradient Boosting",
    "linear_discriminant_analysis": "Linear Discriminant Analysis",
}

DEFAULT_HYPERPARAMETERS = {
    "random_forest": {
        "n_estimators": 100,
        "max_depth": None,
        "min_samples_split": 2,
        "min_samples_leaf": 1,
        "class_weight": None,
    },
    "decision_tree": {
        "max_depth": None,
        "min_samples_split": 2,
        "min_samples_leaf": 1,
        "class_weight": None,
    },
    "logistic_regression": {
        "C": 1.0,
        "max_iter": 1000,
        "class_weight": None,
    },
    "svm_rbf": {
        "C": 1.0,
        "gamma": "scale",
        "class_weight": None,
    },
    "knn": {
        "n_neighbors": 3,
        "weights": "uniform",
    },
    "extra_trees": {
        "n_estimators": 100,
        "max_depth": None,
        "min_samples_split": 2,
        "min_samples_leaf": 1,
        "class_weight": None,
    },
    "gaussian_nb": {
        "var_smoothing": 1e-9,
    },
    "linear_svm": {
        "C": 1.0,
        "max_iter": 2000,
        "class_weight": None,
    },
    "gradient_boosting": {
        "n_estimators": 100,
        "learning_rate": 0.1,
        "max_depth": 3,
        "min_samples_split": 2,
        "min_samples_leaf": 1,
    },
    "hist_gradient_boosting": {
        "max_iter": 100,
        "learning_rate": 0.1,
        "max_leaf_nodes": 15,
        "max_depth": None,
        "min_samples_leaf": 5,
        "l2_regularization": 0.0,
        "class_weight": None,
    },
    "linear_discriminant_analysis": {},
}


def _validate_class_weight(values):
    if values["class_weight"] not in (None, "balanced"):
        raise TrainingValidationError("class_weight must be null or 'balanced'.")


def _validate_tree_options(values, algorithm):
    for name, minimum, maximum in (
        ("min_samples_split", 2, 20),
        ("min_samples_leaf", 1, 50),
    ):
        if name not in values:
            continue
        value = values[name]
        if isinstance(value, bool) or not isinstance(value, int):
            raise TrainingValidationError(f"{name} must be a whole number.")
        if not minimum <= value <= maximum:
            raise TrainingValidationError(
                f"{name} must be between {minimum} and {maximum}."
            )

    max_depth = values["max_depth"]
    max_depth_limit = 10 if algorithm == "gradient_boosting" else 50
    if max_depth is not None and (
        isinstance(max_depth, bool)
        or not isinstance(max_depth, int)
        or not 1 <= max_depth <= max_depth_limit
    ):
        raise TrainingValidationError(
            f"max_depth must be null or an integer from 1 to {max_depth_limit}."
        )

    if "n_estimators" in values:
        n_estimators = values["n_estimators"]
        if isinstance(n_estimators, bool) or not isinstance(n_estimators, int):
            raise TrainingValidationError("n_estimators must be a whole number.")
        if not 10 <= n_estimators <= 500:
            raise TrainingValidationError("n_estimators must be between 10 and 500.")

    if "class_weight" in values:
        _validate_class_weight(values)
    if algorithm == "gradient_boosting":
        _validate_positive_number("learning_rate", values["learning_rate"], 0.001, 1)


def _validate_positive_number(name, value, minimum, maximum):
    try:
        valid_number = (
            not isinstance(value, bool)
            and isinstance(value, (int, float))
            and math.isfinite(value)
            and minimum <= value <= maximum
        )
    except OverflowError:
        valid_number = False
    if not valid_number:
        raise TrainingValidationError(
            f"{name} must be a number between {minimum} and {maximum}."
        )


def normalize_hyperparameters(hyperparameters, algorithm="random_forest"):
    """Apply classifier defaults and reject unknown or unbounded options."""
    if not isinstance(algorithm, str) or algorithm not in DEFAULT_HYPERPARAMETERS:
        raise TrainingValidationError(
            "Unsupported classifier. Choose one of the available classifiers."
        )
    if not isinstance(hyperparameters, dict):
        raise TrainingValidationError("Hyperparameters must be an object.")

    defaults = DEFAULT_HYPERPARAMETERS[algorithm]
    unknown = set(hyperparameters) - set(defaults)
    if unknown:
        names = ", ".join(sorted(unknown))
        raise TrainingValidationError(
            f"Unsupported {CLASSIFIER_LABELS[algorithm]} option(s): {names}."
        )

    values = {**defaults, **hyperparameters}
    if algorithm in {
        "random_forest",
        "decision_tree",
        "extra_trees",
        "gradient_boosting",
    }:
        _validate_tree_options(values, algorithm)
    elif algorithm == "logistic_regression":
        _validate_positive_number("C", values["C"], 0.001, 1000)
        max_iter = values["max_iter"]
        if isinstance(max_iter, bool) or not isinstance(max_iter, int):
            raise TrainingValidationError("max_iter must be a whole number.")
        if not 100 <= max_iter <= 2000:
            raise TrainingValidationError("max_iter must be between 100 and 2000.")
        _validate_class_weight(values)
    elif algorithm == "svm_rbf":
        _validate_positive_number("C", values["C"], 0.001, 1000)
        gamma = values["gamma"]
        if gamma not in ("scale", "auto"):
            _validate_positive_number("gamma", gamma, 0.000001, 10)
        _validate_class_weight(values)
    elif algorithm == "knn":
        neighbors = values["n_neighbors"]
        if isinstance(neighbors, bool) or not isinstance(neighbors, int):
            raise TrainingValidationError("n_neighbors must be a whole number.")
        if not 1 <= neighbors <= 50:
            raise TrainingValidationError("n_neighbors must be between 1 and 50.")
        if values["weights"] not in ("uniform", "distance"):
            raise TrainingValidationError(
                "weights must be 'uniform' or 'distance'."
            )
    elif algorithm == "gaussian_nb":
        _validate_positive_number(
            "var_smoothing", values["var_smoothing"], 1e-12, 1e-3
        )
    elif algorithm == "linear_svm":
        _validate_positive_number("C", values["C"], 0.001, 1000)
        max_iter = values["max_iter"]
        if isinstance(max_iter, bool) or not isinstance(max_iter, int):
            raise TrainingValidationError("max_iter must be a whole number.")
        if not 100 <= max_iter <= 5000:
            raise TrainingValidationError("max_iter must be between 100 and 5000.")
        _validate_class_weight(values)
    elif algorithm == "hist_gradient_boosting":
        max_iter = values["max_iter"]
        if isinstance(max_iter, bool) or not isinstance(max_iter, int):
            raise TrainingValidationError("max_iter must be a whole number.")
        if not 10 <= max_iter <= 500:
            raise TrainingValidationError("max_iter must be between 10 and 500.")
        _validate_positive_number("learning_rate", values["learning_rate"], 0.001, 1)
        max_depth = values["max_depth"]
        if max_depth is not None and (
            isinstance(max_depth, bool)
            or not isinstance(max_depth, int)
            or not 1 <= max_depth <= 50
        ):
            raise TrainingValidationError(
                "max_depth must be null or an integer from 1 to 50."
            )
        max_leaf_nodes = values["max_leaf_nodes"]
        if isinstance(max_leaf_nodes, bool) or not isinstance(max_leaf_nodes, int):
            raise TrainingValidationError("max_leaf_nodes must be a whole number.")
        if not 2 <= max_leaf_nodes <= 63:
            raise TrainingValidationError("max_leaf_nodes must be between 2 and 63.")
        _validate_positive_number(
            "l2_regularization", values["l2_regularization"], 0, 100
        )
        _validate_class_weight(values)
    return values
