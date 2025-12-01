# Position API

This module defines the Position router for handling API endpoints related to dashcam position.

## Endpoints

---

### GET `/position/latest`

Retrieves the most recent position from the GNSS receiver. Filters out invalid coordinates and private locations.

#### Response

**Success (200 OK):**

```json
{
  "id": 9842,
  "utc_time": "2025-10-24 20:04:41.999665",
  "latitude": 37.7866631,
  "longitude": -122.3981371,
  "altitude": -19.985,
  "estimated_speed": 0.013,
  "hdop": 0.74,
  "gdop": 1.41,
  "eph": 0.842
}
```

**Empty response (200 OK) - No valid position or private location:**

```json
{}
```

**Error (500 Internal Server Error):**

```json
{
  "error": "..."
}
```

#### Response Fields

| Field             | Type   | Description                                                        |
| ----------------- | ------ | ------------------------------------------------------------------ |
| `id`              | number | Internal row identifier                                            |
| `utc_time`        | string | UTC timestamp of the GNSS fix                                      |
| `latitude`        | number | Latitude in decimal degrees (WGS84)                                |
| `longitude`       | number | Longitude in decimal degrees (WGS84)                               |
| `altitude`        | number | Height in meters above the WGS84 reference ellipsoid               |
| `estimated_speed` | number | Estimated ground speed in meters per second (m/s)                  |
| `hdop`            | number | Horizontal dilution of precision                                   |
| `gdop`            | number | Geometric dilution of precision                                    |
| `eph`             | number | Estimated standard deviation of horizontal position error (meters) |

---
