# Cached Imagery API

---

## GET `/cache/list`

Returns an array of parsed cache items.

### Query params

| Name   | Type     | Required | Description |
|--------|----------|----------|-------------|
| since  | number   | no       | Lower bound (inclusive) for `ts` filter. |
| until  | number   | no       | Upper bound (inclusive) for `ts` filter. |

Notes:
- `since` and `until` should be numeric timestamps (Unix ms)
- the response will be ordered by ts ascending

### Response

**200 OK**

JSON array:

```json
[
  { "ts": 1734567890123, "lat": 37.7749, "lon": -122.4194 },
  { "ts": 1734567990123, "lat": 37.7750, "lon": -122.4195 }
]
```

**Error (500 Internal Server Error):**
Returned when the server cannot read the cached directory for an unexpected reason
```json
{
  "error": "Failed to list cache"
}
```
