# File Management API

This module defines the API endpoints to manage files within the plugin cache directory.

Files can be retrieved as static assets at:
`http://192.168.0.10:5000/public/plugin_cache/<file_name>`

## Endpoints

---

### POST `/file/`

Creates a new file in the plugin cache directory.

#### Query Parameters

- `name` (required, string): The name of the file to be created.

#### Request Body

The raw body of the request is saved as the file content.

#### Response

Returns a JSON object:

```json
{ "message": "File created successfully." }
```

On error:

```json
{ "error": "Error writing file." }
```

Errors may also include:

- Missing or invalid `name`
- Invalid file path
- Directory exceeding 500MB limit

---

### DELETE `/file/`

Deletes a specified file from the plugin cache directory.

#### Query Parameters

- `name` (required, string): The name of the file to be deleted.

#### Response

On success:

```json
{ "message": "File deleted successfully." }
```

On error:

```json
{ "error": "File not found or could not be deleted." }
```

Errors may also include missing or invalid `name` or invalid path.

---

### GET `/file/purge`

Purges the plugin cache directory by deleting **all** files within it.

#### Response

On success:

```json
{ "message": "Plugin cache directory purged successfully." }
```

On error:

```json
{ "error": "Error purging plugin cache directory." }
```

---

### GET `/file/exists`

Checks whether a file exists in the plugin cache directory.

#### Query Parameters

- `name` (required, string): The name of the file to check.

#### Response

Returns a JSON object:

```json
{ "exists": true }
```

or

```json
{ "exists": false }
```

On error:

```json
{ "error": "Invalid file name/path." }
```

---

### GET `/file/list`

Retrieves a list of all files currently in the plugin cache directory.

#### Response

Returns a JSON object:

```json
{ "files": ["file1.txt", "subdir/file2.txt", ...] }
```

On error:

```json
{ "error": "Unable to read plugin cache directory." }
```

---

## Notes

- File paths are validated to prevent path traversal.
- File creation is limited by a maximum size of 500MB across the directory.

## Examples
```
curl -X POST "http://192.168.0.10:5000/api/1/file/?name=subdir/test.json" \
     -H "Content-Type: application/json" \
     --data '{"id": 1, "class_label": "traffic-light"}'
{"message":"File created successfully."}

curl "http://192.168.0.10:5000/public/plugin_cache/subdir/test.json"
{"id": 1, "class_label": "traffic-light"}

curl "http://192.168.0.10:5000/api/1/file/exists?name=subdir/test.json"
{"exists":true}

curl "http://192.168.0.10:5000/api/1/file/list"
{"files":["subdir/test.json"]}

curl "http://192.168.0.10:5000/api/1/file/purge"
{"message":"Plugin cache directory purged successfully."}

curl "http://192.168.0.10:5000/api/1/file/list"
{"files":[]}
```

## Collection Management API

These endpoints manage saved sensor data collections including deletion, saving, and restoration.

---

### DELETE `/collection/reset`

Deletes all active landmarks and recording log files.

#### Behavior
- Only works if the system is in development mode. `DEV_MODE === 1` in `/data/external-plugin-config.json`. Example file:
    ```
    {
      "DEV_MODE": 1
    }
    ```
- Deletes:
  - All `.log`, `.log.N`, and related files in `/data/recording/`
  - Landmarks using `deleteAllLandmarks()`

#### Response

On success:
```json
{ "message": "All landmarks and logs deleted." }
```

On error:
```json
{ "error": "Failed to delete landmarks and logs" }
```

---

### POST `/collection/save`

Saves the current sensor data (logs, DB files, landmarks) to a compressed archive.

#### Behavior
- Only works if the system is in development mode. `DEV_MODE === 1` in `/data/external-plugin-config.json`. Example file:
    ```
    {
      "DEV_MODE": 1
    }
    ```
- Copies all relevant data from `/data/recording/` to a time-stamped directory
- Archives the directory to `/data/recording/collection_<timestamp>.tar.gz`
- Green LEDs turn on during the save process

#### Response

```json
{ "message": "Save collection script launched in background." }
```

---

### POST `/collection/load/:cache_name`

Restores a previously saved collection archive.

#### Parameters

- `:cache_name` (string, required): The name of the saved collection archive without the `.tar.gz` extension (e.g. `collection_2025041505`)

#### Behavior
- Only works if the system is in development mode. `DEV_MODE === 1` in `/data/external-plugin-config.json`. Example file:
    ```
    {
      "DEV_MODE": 1
    }
    ```
- Finds the archive at `/data/recording/<cache_name>.tar.gz`
- Deletes current log and DB files
- Extracts the archive
- Restores logs, databases, and landmarks
- Green LEDs turn on during the load process

#### Response

```json
{ "message": "Restore started in background" }
```

---

### Examples

```bash
curl -X DELETE http://192.168.0.10:5000/file/collection/reset
{"message":"All landmarks and logs deleted."}

curl -X POST http://192.168.0.10:5000/file/collection/save
{"message":"Save collection script launched in background."}

curl -X POST http://192.168.0.10:5000/file/collection/load/collection_2025041505
{"message":"Restore started in background"}
```