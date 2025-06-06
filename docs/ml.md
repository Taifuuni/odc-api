
# ML API

This module defines the ML router for handling API endpoints related to external model management and inference.

## Endpoints

---

### GET `/ml/models`

Retrieves a list of all external models with their metadata.

#### Response

- **Status**: 200 OK
- **Body**: JSON array of model records, e.g.:

```json
[
  {
    "model_name": "exampleClassificationModel",
    "image_size": 256,
    "classes": ["classA", "classB"],
    "status": "deployed",
    "error": ""
  },
  ...
]
```

---

### GET `/ml/models/:model_name`

Retrieves the status for a specific model.

#### URL Parameters

- `model_name` (required, string): Name of the model to fetch.

#### Response

- **Status**: 200 OK  
- **Body**: JSON object:

```json
{
  "status": "deployed",
  "error": ""
}
```

- If the model does not exist, returns **404 Not Found** with:

```json
{
  "error": "Model 'model_name' not found"
}
```

---

### POST `/ml/models/deploy`

Deploys a new external model by uploading its blob (OpenVino weights) along with associated metadata.

#### Request

- **Content Type**: `multipart/form-data`
- **Fields**:
  - `model_name` (string, required): Unique name for the model. Must be non-empty.
  - `image_size` (integer, required): Input image size of a square input (e.g., 256).
  - `classes` (JSON-encoded array of strings, required): List of class labels.
  - `weights` (file, required): Binary blob file containing the model weights.

#### Behavior

1. Validate that `model_name`, `image_size`, and `classes` fields are present and valid.
2. If any validation fails, returns **400 Bad Request** with an appropriate error message.
3. If a record with `model_name` already exists and has status `deployed` or `deploying`, returns **409 Conflict**:

   ```json
   {
     "status": "error",
     "error": "Model already deployed. Undeploy it first."
   }
   ```

4. Returns **200 OK** with:

```json
{
  "status": "deploying",
  "error": ""
}
```
5. Status will be switched to **Deployed** when model is actually executed as part of the dashcam pipeline and ready for inference
---

### POST `/ml/models/undeploy/:model_name`

Undeploys and removes a deployed model by name.

#### URL Parameters

- `model_name` (required, string): Name of the model to undeploy.

#### Response

```json
{
  "status": "undeployed",
  "error": ""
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

