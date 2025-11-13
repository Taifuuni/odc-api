# Time API

This module defines the **Time router** for handling API endpoints related to system and GNSS timing data.

## Endpoints

---

### GET `/time/latest`

Retrieves the most recent synchronized GNSS time sample, along with the current system uptime at the time of the request.

#### Response

```json
{
  "syncd": {
    "system_time": "2025-05-05 17:46:37.593365157",
    "uptime_ms": 604185.101204,
    "utc_time": "2025-11-12 08:13:57.592856012"
  },
  "request_uptime_ms": 604370
}
```

#### Response Fields

| Field               | Type   | Description                                                                                 |
| ------------------- | ------ | ------------------------------------------------------------------------------------------- |
| `syncd.system_time` | string | System timestamp when the GNSS sample was recorded                    |
| `syncd.uptime_ms`   | number | System uptime (in milliseconds) when the GNSS sample was recorded                           |
| `syncd.utc_time`    | string | UTC timestamp from GNSS time                                         |
| `request_uptime_ms` | number | System uptime (in milliseconds) at the moment of this API request, read from `/proc/uptime` |

#### Status Codes

| Code | Description                                                                                               |
| ---- | --------------------------------------------------------------------------------------------------------- |
| 200  | Successful retrieval of latest GNSS time data                                                             |
| 404  | The GNSS sample file was not found on the system                                                          |
| 500  | Internal server error JSON                                                         |


---
