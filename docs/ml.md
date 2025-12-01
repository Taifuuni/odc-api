# ML API

This module defines the ML router for handling API endpoints related to external model inference.

## Endpoints

---

### GET `/ml/{model_name}Classifier`

Retrieves the hash and version for the {model_name}Classifier model.

#### Response

- **Status**: 200 OK
- **Body**: JSON object:

```json
{
  "name": "{model_name}Classifier",
  "version": 1,
  "hash": "78095b3e8ea1388adb4e5eba1575f8d6"
}
```

- If the model does not exist, returns **404 Not Found** with:

```json
{
  "error": "Model '{model_name}Classifier' is not yet deployed to this device"
}
```

---

### POST `/ml/classify`

Submits an inference request using a deployed model. Expects a JSON payload with model name and array of observation IDs to classify.

#### Request

**Content Type**: `application/json`

**Body**:

```json
{
  "model_name": "{model_name}Classifier",
  "inputs": [123, 456, 789]
}
```

- `model_name` (string, required): Name of the deployed model (must be "{model_name}Classifier").
- `inputs` (array of numbers, required): Array of observation IDs to classify.

#### Response

**Success (200 OK):**

```json
{
  "status": "success",
  "model_name": "{model_name}Classifier",
  "version": 1,
  "results": {
    "123": { "class": "labelA", "confidence": 0.98, "output": [...] },
    "456": { "class": "labelB", "confidence": 0.87, "output": [...] },
    "789": { "class": "labelC", "confidence": 0.92, "output": [...] }
  }
}
```

**Error (409 Conflict) - Classifier busy:**

```json
{
  "status": "error",
  "error": "busy"
}
```

**Error (400 Bad Request) - Invalid payload:**

```json
{
  "status": "error",
  "error": "Invalid payload format."
}
```

**Error (400 Bad Request) - Model not deployed:**

```json
{
  "status": "error",
  "error": "Model 'exampleModel' isn't deployed to device yet."
}
```

**Error (400 Bad Request) - Inference service not ready:**

```json
{
  "status": "error",
  "error": "Inference service has not started yet, please wait"
}
```

**Error (504 Gateway Timeout) - Request timed out:**

```json
{
  "status": "error",
  "error": "timeout"
}
```

**Error (500 Internal Server Error) - Inference error:**

```json
{
  "status": "error",
  "error": "inference error"
}
```

---
