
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

- **Content Type**: `application/json`
- **Body**:

```json
{
  "model_name": "{model_name}Classifier",
  "inputs": [123, 456, 789]
}
```

  - `model_name` (string, required): Name of the deployed model (must be "{model_name}Classifier").
  - `inputs` (array of numbers, required): Array of observation IDs to classify.

#### Behavior

1. **Busy Check**: If the classifier is currently processing another request, returns **409 Conflict**:

   ```json
   {
     "status": "error",
     "error": "busy"
   }
   ```

2. **Payload Validation**: Validates that `model_name` is a string and `inputs` is an array of numbers; otherwise, returns **400 Bad Request**:

   ```json
   {
     "status": "error",
     "error": "Invalid payload format."
   }
   ```

   If `inputs` contains non-numeric values, returns **400 Bad Request**:

   ```json
   {
     "status": "error",
     "error": "inputs must be array of numbers."
   }
   ```

3. **Model Deployment Check**: Verifies the model name matches the deployed model ("{model_name}Classifier"). If not, returns **400 Bad Request**:

   ```json
   {
     "status": "error",
     "error": "Model 'exampleModel' isn't deployed to device yet."
   }
   ```

4. **Inference Service Ready Check**: If the inference service hasn't started, returns **400 Bad Request**:

   ```json
   {
     "status": "error",
     "error": "Inference service has not started yet, please wait"
   }
   ```

5. **Queue Processing**: Pushes to the inference request queue and waits for a response on the output queue with a timeout of `inputs.length * 2` seconds.

6. **Timeout**: If no response is received within the timeout period, returns **504 Gateway Timeout**:

   ```json
   {
     "status": "error",
     "error": "timeout"
   }
   ```

7. **Success Response**: Returns **200 OK** with classification results:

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

8. **Inference Error**: If the inference process fails, returns **500 Internal Server Error**:

   ```json
   {
     "status": "error",
     "error": "inference error"
   }
   ```

   Or for other internal errors:

   ```json
   {
     "status": "error",
     "error": "Internal server error"
   }
   ```
---

## Error Handling

- **400 Bad Request**: Malformed request payload, missing/invalid fields, inputs not all numbers, model not deployed, or inference service not ready.
- **404 Not Found**: Model not found in GET `/{model_name}Classifier`.
- **409 Conflict**: Classifier is busy processing another request.
- **500 Internal Server Error**: Unexpected server-side error, invalid JSON in inference response, or inference process failure.
- **504 Gateway Timeout**: Inference request timed out waiting for the model response (timeout = inputs.length * 2 seconds).

