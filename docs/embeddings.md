# Embeddings API

This module defines the Embeddings router for handling API endpoints that serve JSON embedding files stored on the device.

Embedding files are cached on-device at `/data/embeddings-cache` and follow the naming convention:

```
<unix_timestamp_ms>_<lat>_<lon>.json
```

The leading numeric portion of each filename is used as the timestamp for filtering.

## Endpoints

---

### GET `/embeddings`

Returns the parsed contents of all `.json` embedding files whose filename timestamp falls within the given time range.

#### Query Parameters

- `since` (optional, number): Unix timestamp in milliseconds (inclusive). Only files with a timestamp ≥ `since` are returned.
- `until` (optional, number): Unix timestamp in milliseconds (inclusive). Only files with a timestamp ≤ `until` are returned.

If both are provided, results are filtered between `since` and `until`. If only one is provided, filtering is applied accordingly. If neither is provided, all files are returned (up to 5000 most-recent).

Results are sorted **ascending by timestamp**.

#### Response

**Success (200 OK):**

Returns a JSON array of embedding objects:

```json
[
  {
    "filename": "1715027100000_37.89110258625621_-122.12557952232824.json",
    "timestamp_ms": 1715027100000,
    "data": {  
        "lat": 37.89110258625621,
        "lon": -122.12557952232824,
        "embedding": [
            0.014293870888650417,
            0,
            0.04968005418777466,
            0.028542038053274155,
            0.00799245573580265,
            ...
        ]
    }
  }
]
```

**Empty response (200 OK) — no files match or directory does not exist:**

```json
[]
```

#### Response Object Fields

| Field       | Type   | Description                                              |
| ----------- | ------ | -------------------------------------------------------- |
| `filename`  | string | Original filename from the cache directory               |
| `timestamp` | number | Unix timestamp (ms) parsed from the filename             |
| `data`      | object | Parsed JSON contents of the embedding file               |

#### Error Responses

**400 Bad Request — invalid `since`:**

```json
{ "error": "Invalid 'since' parameter – must be a non-negative integer." }
```

**400 Bad Request — invalid `until`:**

```json
{ "error": "Invalid 'until' parameter – must be a non-negative integer." }
```

**500 Internal Server Error:**

```json
{ "error": "Failed to read embeddings cache." }
```

#### Notes

- Files that cannot be read or parsed as valid JSON are silently skipped with a server-side log.
- Files whose names do not begin with a numeric timestamp are ignored.
- Non-`.json` files in the cache directory are always ignored.

## Examples

```http
GET /embeddings
```

Returns all embedding files (up to 5000), sorted oldest-first.

---

```http
GET /embeddings?since=1715027100000&until=1716034612300
```

Returns only embeddings whose filename timestamp falls between the two values (inclusive).

---

```http
GET /embeddings?since=1715027100000
```

Returns all embeddings with a timestamp at or after `1715027100000`.

---
