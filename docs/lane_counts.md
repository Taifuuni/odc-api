# Lane Counts API

This document defines the **Lane Counts** router for simple access to lane count detections.

> Field description:
>
> - `id` — unique row id
> - `ts` — observation timestamp (Unix epoch ms)
> - `image_name` — associated image filename
> - `cam_lat` - latitude of the dashcam
> - `cam_lon` - longitude of the dashcam
> - `count` — count of the lanes detected on the image

---

## Endpoints

### GET `/lane_counts/`

Retrieves lane count rows. If no filters are provided, returns the last **1000** rows by `id` (ascending).

**Query Parameters**

- `since` (optional, number): Unix timestamp **ms** (inclusive). Return rows with `ts >= since`.
- `until` (optional, number): Unix timestamp **ms** (inclusive). Return rows with `ts <= until`.

**Response**

A JSON array of lane count objects:

```json
[
  {
    "id": 23,
    "ts": 1739373464,
    "image_name": "1739373454_391000_1128244.jpg",
    "cam_lat": 37.891717742293274,
    "cam_lon": -122.12098873508988,
    "count": 2
  }
]
```

---

### GET `/lane_counts/last/:n`

Retrieves the last **n** lane count rows, ordered by ascending `id` (most recent first).

**URL Parameters**

- `n` (required, number): Number of rows to return (positive integer).

**Response**

Same structure as above.

---

### GET `/lane_counts/id/:id`

Retrieves **all** rows with `id >= :id`, ordered by ascending `id`.

**URL Parameters**

- `id` (required, number): Starting row id (inclusive).

**Response**

Same structure as above.

---

## Error Handling

- **400 Bad Request**: Invalid parameter (non‑integer `n`/`id`, negative values, etc.).
- **500 Internal Server Error**: Unexpected database or server error.

---

## Notes

- Default page size for the unfiltered list endpoint is **1000** records
