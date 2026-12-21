import 'dart:convert';

import 'package:http/http.dart' as http;

class ApiException implements Exception {
  const ApiException(this.message, {this.statusCode});

  final String message;
  final int? statusCode;

  @override
  String toString() => 'ApiException($statusCode): $message';
}

/// Optional REST client for a future standalone SnapFind backend.
///
/// The mobile app works fully offline without it; [AppConfig.apiBaseUrl]
/// enables these calls. The contract lives in `API_CONTRACT.md`.
class SnapFindApiClient {
  SnapFindApiClient({
    required String baseUrl,
    http.Client? httpClient,
    this.timeout = const Duration(seconds: 15),
  }) : _baseUrl = baseUrl.replaceFirst(RegExp(r'/+$'), ''),
       _client = httpClient ?? http.Client();

  final String _baseUrl;
  final http.Client _client;
  final Duration timeout;

  Uri _uri(String path, [Map<String, String>? query]) {
    final uri = Uri.parse('$_baseUrl$path');
    return query == null || query.isEmpty
        ? uri
        : uri.replace(queryParameters: query);
  }

  Future<Map<String, dynamic>> health() async {
    final body = await _get(_uri('/health'));
    return _asMap(body);
  }

  Future<List<Map<String, dynamic>>> listImages({int limit = 200}) async {
    final body = await _get(_uri('/images', {'limit': '$limit'}));
    return _asList(body);
  }

  Future<List<Map<String, dynamic>>> search({
    required String query,
    String mode = 'all',
    String? folder,
  }) async {
    final body = await _post(_uri('/search'), {
      'query': query,
      'mode': mode,
      if (folder != null) 'folder': folder,
    });
    final map = _asMap(body);
    return _asList(map['results']);
  }

  Future<Map<String, dynamic>> runOcr({
    required List<String> imageIds,
    List<String> scripts = const ['latin'],
  }) async {
    final body = await _post(_uri('/ocr'), {
      'image_ids': imageIds,
      'scripts': scripts,
    });
    return _asMap(body);
  }

  Future<Object?> _get(Uri uri) async {
    final response = await _client.get(uri).timeout(timeout);
    return _decode(response);
  }

  Future<Object?> _post(Uri uri, Map<String, Object?> payload) async {
    final response = await _client
        .post(
          uri,
          headers: const {'content-type': 'application/json'},
          body: jsonEncode(payload),
        )
        .timeout(timeout);
    return _decode(response);
  }

  Object? _decode(http.Response response) {
    final text = response.body;
    Object? decoded;
    if (text.isNotEmpty) {
      try {
        decoded = jsonDecode(text);
      } catch (_) {
        decoded = null;
      }
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final message = decoded is Map<String, dynamic>
          ? (decoded['error']?.toString() ?? 'Request failed')
          : 'Request failed';
      throw ApiException(message, statusCode: response.statusCode);
    }
    return decoded;
  }

  Map<String, dynamic> _asMap(Object? value) {
    if (value is Map<String, dynamic>) return value;
    throw const ApiException('Unexpected response shape (expected object).');
  }

  List<Map<String, dynamic>> _asList(Object? value) {
    if (value is List) {
      return value
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList();
    }
    throw const ApiException('Unexpected response shape (expected array).');
  }

  void close() => _client.close();
}
