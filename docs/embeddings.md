# Embeddings API

Endpoints for querying embeddings recorded on the device.

## Endpoints

---

### GET `/embeddings`

Returns embedding records whose `timestamp` falls within the given time range, sorted ascending by `timestamp_ms`. If no range is provided, all records are returned.

#### Query Parameters

| Parameter | Type   | Required | Description                                                      |
| --------- | ------ | -------- | ---------------------------------------------------------------- |
| `since`   | number | No       | Unix timestamp in milliseconds (inclusive lower bound).          |
| `until`   | number | No       | Unix timestamp in milliseconds (inclusive upper bound).          |

#### Response

**200 OK** — array of embedding objects:

```json
[
  {
    "id": 1,
    "model_name": "sign-classifier",
    "model_version": "1.0.0",
    "image_name": "frame_001.jpg",
    "embeddings": "[0.1, 0.4, 0.02, ...]",
    "classification": "stop_sign",
    "timestamp_ms": 1715027100000,
    "lat": 37.889,
    "lon": -122.093
  }
]
```

**200 OK** — empty array if no records match:

```json
[]
```

#### Response Object Fields

| Field            | Type          | Description                                       |
| ---------------- | ------------- | ------------------------------------------------- |
| `id`             | number        | Record ID.                                        |
| `model_name`     | string \| null | Name of the model that produced the embedding.   |
| `model_version`  | string \| null | Version of the model.                            |
| `image_name`     | string \| null | Name of the source image frame.                  |
| `embeddings`     | string \| null | JSON-encoded embedding vector.                   |
| `classification` | string \| null | Predicted class label.                           |
| `timestamp_ms`   | number \| null | Unix timestamp in milliseconds.                  |
| `lat`            | number \| null | Latitude at time of capture.                     |
| `lon`            | number \| null | Longitude at time of capture.                    |

#### Error Responses

**400 Bad Request** — `since` or `until` is negative:

```json
{ "error": "Invalid 'since' parameter – must be a non-negative integer." }
```

**400 Bad Request** — `since` is later than `until`:

```json
{ "error": "'since' parameter must be earlier than 'until'" }
```

**500 Internal Server Error:**

```json
{ "error": "Failed to read embeddings." }
```

## Examples

```http
GET /embeddings
```

Returns all embedding records, sorted oldest-first.

---

```http
GET /embeddings?since=1715027100000&until=1716034612300
```

Returns only records whose timestamp falls between the two values (inclusive).

---

```http
GET /embeddings?since=1715027100000
```

Returns all records with a timestamp at or after `1715027100000`.
