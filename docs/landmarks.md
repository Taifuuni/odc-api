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
    "width": 0.59,
    "height": 0.72,
    "attributes": {
      "speed_label": 50,
      "speed_label_conf": 0.999674
    }
  }
]
```

#### Landmark Object Fields

| Field                    | Type   | Description                               |
| ------------------------ | ------ | ----------------------------------------- |
| `id`                     | number | Unique landmark identifier                |
| `class_label`            | string | Type/category of the landmark             |
| `class_label_confidence` | string | Confidence of landmark label              |
| `ts`                     | number | Representative observation timestamp (ms) |
| `lat`                    | number | Latitude in decimal degrees               |
| `lon`                    | number | Longitude in decimal degrees              |
| `alt`                    | number | Altitude in meters                        |
| `pos_confidence`         | number | Positional confidence (0.0 - 1.0)         |
| `azimuth`                | number | Orientation or heading (degrees)          |
| `attributes`             | object | Optional parsed attributes (if present)   |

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

Retrieves all landmarks starting with the specified ID (inclusive).

#### URL Parameters

- `id` (required, number): Starting landmark ID.

#### Response

Returns a JSON array of landmark objects (same structure as above).

---

### GET `/landmarks/latest`

Retrieves the most recent landmark object.

#### Response

**Success (200 OK):**

```json
{
  "last_landmark": {
    ...most recent landmark object...
  }
}
```

**Error (404 Not Found):**

```json
{
  "error": "No observations or landmarks found within the given class label set."
}
```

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
    "unix_timestamp" : 1745427610345,
    "latitude": 37.6411744198726,
    "longitude": -122.405861053677,
    "altitude": -28.0009404761905,
    "estimated_speed": 28.7596985271999,
    "eph": 0.359
  },
  {
    "unix_timestamp" : 1745427611547,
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

### GET `/landmarks/images/:id`

Retrieves observation image file path for a given landmark.

#### URL Parameters

- `id` (required, number): Landmark ID.

#### Response

**Success (200 OK):**

```json
[
  "/data/cached_observations/12345/1746377552_043000_2945056.jpg"
]
```

**Error (400 Bad Request):**

```json
{
  "error": "Invalid landmark_id"
}
```

**Error (404 Not Found):**

```json
{
  "error": "No images found for landmark 123"
}
```

**Error (500 Internal Server Error):**

```json
{
  "error": "Failed to retrieve images"
}
```

---

### GET `/landmarks/boundingBox/:id`

Retrieves the bounding box coordinates for the specified landmark ID.
The bounding box is defined by four numeric coordinates: x1, x2, y1, and y2.

#### Path Parameters

- id (number, required): The ID of the landmark.

#### Response

**Success (200 OK):**

```json
{
  "width": 1920,
  "height": 1080,
  "boundingBox": {
    "x1": 123.456,
    "x2": 789.012,
    "y1": 345.678,
    "y2": 901.234
  },
  "chip_id": 12345,
  "confidence": 0.95,
  "ts": 1716020000000,
  "lat": 37.773972,
  "lon": -122.431297,
  "heading": 120.5
}
```

#### Response Fields

| Field         | Type   | Description                                      |
| ------------- | ------ | ------------------------------------------------ |
| `width`       | number | Width of the image in pixels                     |
| `height`      | number | Height of the image in pixels                    |
| `boundingBox` | object | Bounding box coordinates (x1, x2, y1, y2)       |
| `chip_id`     | number | Observation ID for the chip                      |
| `confidence`  | number | Detection confidence score (0.0 - 1.0)          |
| `ts`          | number | Observation timestamp in milliseconds            |
| `lat`         | number | Latitude at time of observation                  |
| `lon`         | number | Longitude at time of observation                 |
| `heading`     | number | Heading in degrees at time of observation         |

**Error (400 Bad Request):**

```json
{
  "error": "Invalid landmark_id"
}
```

**Error (404 Not Found):**

```json
{
  "error": "No valid images found for landmark 123"
}
```

**Error (500 Internal Server Error):**

```json
{
  "error": "Failed to retrieve bounding box"
}
```

---

### PUT `/landmarks/upload`

Uploads the specified image file to the target URL. The image file MUST have been returned by the `/landmarks/images/:id` endpoint.

#### Request Body (JSON)

```json
{
  "url": "https://your-http-service/upload",
  "landmarkId": 1,
  "headers": "{\"Authorization\": \"Bearer your_token\"}"
}
```

**Fields:**

- `url` (string, required): Target URL to upload images to
- `landmarkId` (number, required): ID of the landmark to get the image from
- `headers` (string, optional): JSON string of additional headers to include in the request

#### Response

**Success (200 OK):**

```json
{
  "result": 200
}
```

**Error (400 Bad Request):**

```json
{
  "error": "Must include url (string), and landmarkId (number)"
}
```

**Error (404 Not Found):**

```json
{
  "error": "No valid images found to upload"
}
```

**Error (500 Internal Server Error):**

```json
{
  "error": "Error in PUT /upload/ ..."
}
```

---

### DELETE `/landmarks/deleteAll`

Deletes all previously recorded landmark records from the database.

#### Response

**Success (200 OK):**

```json
{
  "message": "All landmarks deleted."
}
```

**Error (403 Forbidden):**

```json
{
  "error": "Not in dev mode. Deletion not allowed."
}
```

**Error (500 Internal Server Error):**

```json
{
  "error": "Failed to delete landmarks"
}
```

---

### GET `/landmarks/:id/chips`

Retrieves chip endpoints for latest observation associated with a specified landmark ID. Each "chip" corresponds to a bounding-box crop of the observation image.

#### URL Parameters

- `id` (required, number): Landmark ID.

#### Response

**Success (200 OK):**

```json
[
  {
    "chip_id": 5679,
    "path": "/landmarks/123/chips/5679",
    "image_name": "1746377551_043000_2945055.jpg"
  }
]
```

#### Response Fields

| Field        | Type   | Description                                      |
| ------------ | ------ | ------------------------------------------------ |
| `chip_id`    | number | Observation ID for the chip                      |
| `path`       | string | Endpoint path to retrieve the cropped chip image |
| `image_name` | string | Filename of the source observation image         |

**Error (400 Bad Request):**

```json
{
  "error": "Invalid landmark ID"
}
```

**Error (404 Not Found):**

```json
{
  "error": "No observations found for landmark 123"
}
```

**Error (500 Internal Server Error):**

```json
{
  "error": "Internal server error"
}
```

---

### GET `/landmarks/:id/chips/:chip_id`

Retrieves a cropped image ("chip") for a specific observation associated with the given landmark. The chip is a bounding-box crop of the original observation image.

#### URL Parameters

- `id` (required, number): Landmark ID (used to group observations; must match the landmark in question).
- `chip_id` (required, number): Observation ID whose bounding-boxed image should be returned.

#### Response

**Success (200 OK):**

- Content-Type: image/jpeg
- Binary JPEG image data

**Error (400 Bad Request):**

```
Invalid chip ID
```

**Error (404 Not Found):**

```
Observation not found
```

or

```
Base image not found
```

**Error (500 Internal Server Error):**

```
Internal server error
```

---

### GET `/landmarks/construction/zones`

Retrieves roadwork/construction zones as polygons based on recorded observations. Zones are automatically clustered based on proximity between consecutive observations.

#### Query Parameters

- `startId` (optional, number): Filters results before this landmark Id

#### Response

**Success (200 OK):**

Returns a GeoJSON FeatureCollection of polygons, observation counts within the polygon, and associated landmark IDs.

```json
[
  {
    "type": "Feature",
    "properties": {
      "observationCounts": {
        "roadwork-cone": 7,
        "roadwork-post": 1
      },
      "landmarkIds": {
        "roadwork-cone": [277]
      }
    },
    "geometry": {
      "type": "Polygon",
      "coordinates": [
        [
          [-122.397200441761, 37.7853209090367],
          [-122.397178642718, 37.7853416582775],
          [-122.397176674651, 37.7852942982313],
          [-122.397196172673, 37.785262741505],
          [-122.397201482902, 37.7852773728388],
          [-122.397204142894, 37.7852849471961],
          [-122.397200441761, 37.7853209090367]
        ]
      ]
    }
  },
  {
    "type": "Feature",
    "properties": {
      "observationCounts": {
        "roadwork-cone": 5
      },
      "landmarkIds": {
        "roadwork-cone": [278]
      }
    },
    "geometry": {
      "type": "Polygon",
      "coordinates": [
        [
          [-122.396920803152, 37.7854271512369],
          [-122.396925121221, 37.7854320524271],
          [-122.396919265087, 37.7854397255691],
          [-122.396894604398, 37.7854280824287],
          [-122.396905045785, 37.7854160392818],
          [-122.396920803152, 37.7854271512369]
        ]
      ]
    }
  }
]
```

**Empty response (200 OK) - No roadwork observations:**

```json
[]
```

**Error (500 Internal Server Error):**

```json
{
  "error": "Internal server error"
}
```

---
