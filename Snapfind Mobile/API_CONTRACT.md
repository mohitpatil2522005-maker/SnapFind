# SnapFind Mobile — optional REST API contract

`SnapFindApiClient` (`lib/src/services/api_client.dart`) is an **optional**
client for a future standalone SnapFind backend. The mobile app works fully
offline without it: no screen currently calls it, and it is enabled only
when the build sets a base URL.

## Configuration

```powershell
flutter run --dart-define=SNAPFIND_API_URL=https://api.example.com
```

- Base URL: value of `SNAPFIND_API_URL` (`AppConfig.apiBaseUrl`). Trailing
  slashes are stripped by the client.
- Timeout: 15 seconds per request (`SnapFindApiClient.timeout`).
- Content type: `application/json` for POST bodies. No auth header is sent
  by the client today; add one when a backend exists.

## Endpoints

### `GET /health`

Health probe.

- Response `200`: JSON object, e.g. `{"ok": true}`.
- Client: `Future<Map<String, dynamic>> health()`

### `GET /images?limit=<n>`

List images (most recent first is recommended).

- Query: `limit` (integer, client default `200`).
- Response `200`: JSON array of image objects.
- Client: `Future<List<Map<String, dynamic>>> listImages({int limit = 200})`

### `POST /search`

Search images by text/filename.

Request body:

```json
{
  "query": "receipt",
  "mode": "all",
  "folder": "Gallery"
}
```

- `query` (string, required)
- `mode` (string, optional, default `"all"`; expected values:
  `all` | `text` | `filename`)
- `folder` (string, optional; omitted from the JSON body when null)

- Response `200`: `{"results": [ ...image objects... ]}`.
- Client: `Future<List<Map<String, dynamic>>> search({required String query, String mode, String? folder})`

### `POST /ocr`

Queue/run OCR for existing images.

Request body:

```json
{
  "image_ids": ["a", "b"],
  "scripts": ["latin"]
}
```

- `image_ids` (array of strings, required)
- `scripts` (array of strings, optional, default `["latin"]`; expected
  values match `OcrScript.id`: `latin` | `devanagari` | `japanese` |
  `korean` | `chinese`)

- Response `200`: JSON object describing the queued/completed work.
- Client: `Future<Map<String, dynamic>> runOcr({required List<String> imageIds, List<String> scripts})`

## Errors

- Any non-2xx response throws `ApiException(message, statusCode:)` where
  `message` is the JSON body's `error` field when present, otherwise
  `"Request failed"`.
- A 2xx response with an unexpected JSON shape (object expected, array
  received, or vice versa) also throws `ApiException`.
- Network failures and timeouts propagate as the underlying
  `http`/timeout exception — callers should treat them as transient.

Example error body:

```json
{"error": "boom"}
```
