
# ML API

This module defines the ML router for handling API endpoints related to external model inference.

## Endpoints

---

### GET `/ml/models/:model_name`

Retrieves the hash and version for a specific model.

#### URL Parameters

- `model_name` (required, string): Name of the model to fetch.

#### Response

- **Status**: 200 OK  
- **Body**: JSON object:

```json
{
  "name": "modelName",
  "version": 1,
  "hash": "78095b3e8ea1388adb4e5eba1575f8d6"
}
```

- If the model does not exist, returns **404 Not Found** with:

```json
{
  "error": "Model 'model_name' is not yet deployed to this device"
}
```

---

### POST `/ml/classify`

Submits an inference request using a deployed model. Expects a JSON payload.

#### Request

- **Content Type**: `application/json`
- **Body**:

```json
{
  "model_name": "exampleModel",
  "inputs": [123, 456, 789]
}
```

  - `model_name` (string, required): Name of the deployed model.
  - `inputs` (array of numbers, required): Array of observation IDs to classify.

#### Behavior

1. If the service is currently busy processing another request, returns **409 Conflict**:

   ```json
   {
     "status": "error",
     "error": "busy"
   }
   ```

2. Validates that `model_name` is a string and `inputs` is an array of numbers; otherwise, returns **400 Bad Request**:

   ```json
   {
     "status": "error",
     "error": "Invalid payload format."
   }
   ```

3. Checks that the model exists and has `status === "deployed"`. If not, returns **400 Bad Request** with:

   ```json
   {
     "status": "error",
     "error": "Model 'exampleModel' is not deployed yet"
   }
   ```

4. Returns **200 OK**:

     ```json
     {
       "status": "success",
       "model_name": "exampleModel",
       "version": 1,
       "results": {
         "123": { "class": "labelA", "confidence": 0.98, "output": [...] },
         "456": { "class": "labelB", "confidence": 0.87, "output": [...] },
         "789": { "class": "labelC", "confidence": 0.92, "output": [...] }
       }
     }
     ```

   - Otherwise, returns **500 Internal Server Error** with:

     ```json
     {
       "status": "error",
       "error": "<error message>"
     }
     ```
---

## Error Handling

- **400 Bad Request**: Malformed request payload or missing/invalid fields.
- **404 Not Found**: Model not found in GET `/models/:model_name` or `undeploy/:model_name`.
- **409 Conflict**: Model already deployed or classifier busy.
- **500 Internal Server Error**: Unexpected server-side error.
- **504 Gateway Timeout**: Inference request timed out waiting for the model response.

