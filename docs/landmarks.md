# Landmarks API

This module defines the Landmarks router for handling API endpoints related to object observations and their associated landmarks.

## Endpoints

---

### GET `/landmarks/`

Retrieves a list of landmarks with an associated observation timestamp.

#### Query Parameters

- `since` (optional, number): Unix timestamp (inclusive). Filters results from this timestamp.
- `until` (optional, number): Unix timestamp (inclusive). Filters results until this timestamp.

If both are provided, results are filtered between `since` and `until`. If only one is provided, filtering is applied accordingly. If neither is provided, the last 5000 landmarks are returned.

#### Response

Returns a JSON array of landmark objects:

```json
[
  {
    "id": 101,
    "class_label": "speed-limit",
    "ts": 1716020000000,
    "lat": 37.773972,
    "lon": -122.431297,
    "alt": 15,
    "pos_confidence": 0.98,
    "azimuth": 120,
    "attributes": {
      "speed_label": 50,
      "speed_label_conf": 0.999674
    }
  }
]
```

#### Landmark Object Fields

| Field             | Type     | Description                                      |
|------------------|----------|--------------------------------------------------|
| `id`             | number   | Unique landmark identifier                       |
| `class_label`    | string   | Type/category of the landmark                    |
| `ts`             | number   | Representative observation timestamp (ms)       |
| `lat`            | number   | Latitude in decimal degrees                      |
| `lon`            | number   | Longitude in decimal degrees                     |
| `alt`            | number   | Altitude in meters                               |
| `pos_confidence` | number   | Positional confidence (0.0 - 1.0)                |
| `azimuth`        | number   | Orientation or heading (degrees)                 |
| `attributes`     | object   | Optional parsed attributes (if present)          |


## Example

```http
GET /landmarks/?since=1715027100000&until=1716034612300
```

Retrieves all landmarks observed between two timestamps (inclusive), in JSON format.

---

### GET `/landmarks/last/:n`

Retrieves the last **n** landmarks, sorted by descending ID.

#### URL Parameters

- `n` (required, number): Number of recent landmark records to retrieve.

#### Response

Returns a JSON array of landmark objects (same structure as above).

---

### GET `/landmarks/id/:id`

Retrieves all landmarks starting with the specified ID (inclusive). If no matching landmark is found, falls back to the last 5000 landmarks.

#### URL Parameters

- `id` (required, number): Starting landmark ID.

#### Response

Returns a JSON array of landmark objects (same structure as above).

---

### GET `/landmarks/latest`

Retrieves the most recent observation and landmark IDs.

#### Response

```json
{
  "last_observation_id": 4124,
  "last_landmark_id": 1209
}
```

#### Response Fields

| Field                  | Type   | Description                                  |
|------------------------|--------|----------------------------------------------|
| `last_observation_id` | number | Most recent observation row ID               |
| `last_landmark_id`    | number | Most recent landmark row ID                  |

---

### GET `/landmarks/positionContext/:id`

Retrieves positions nearby specified landmark ID.

#### URL Parameters

- `id` (required, number): Landmark ID.

#### Response

Returns a JSON array of positions.


```json
[
  {
    "latitude": 37.6411744198726,
    "longitude": -122.405861053677,
    "altitude": -28.0009404761905,
    "estimated_speed": 28.7596985271999,
    "eph": 0.359
  },
  {
    "latitude": 37.6413001854137,
    "longitude": -122.405890111928,
    "altitude": -27.9415021459227,
    "estimated_speed": 28.8591388162114,
    "eph": 0.358763948497854
  },
  ...
]
```

---
