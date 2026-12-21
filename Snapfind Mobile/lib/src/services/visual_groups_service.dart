import 'package:uuid/uuid.dart';

import '../models/image_group.dart';
import '../models/image_record.dart';
import 'database_helper.dart';

class VisualCandidate {
  const VisualCandidate({
    required this.imageId,
    required this.hash,
    required this.createdAt,
  });

  final String imageId;
  final BigInt hash;
  final int createdAt;
}

int hammingDistance(BigInt a, BigInt b) {
  var x = a ^ b;
  var count = 0;
  while (x != BigInt.zero) {
    if ((x & BigInt.one) == BigInt.one) count++;
    x = x >> 1;
  }
  return count;
}

BigInt? parseAhash(String? hex) {
  if (hex == null || hex.length != 16) return null;
  return BigInt.tryParse(hex, radix: 16);
}

/// Greedy clustering by average-hash distance. Clusters with a single photo
/// are dropped; only look-alike groups are returned.
List<List<String>> clusterVisualCandidates(
  List<VisualCandidate> candidates, {
  int thresholdBits = 10,
}) {
  final clusters = <List<String>>[];
  final representatives = <BigInt>[];

  for (final candidate in candidates) {
    var bestIndex = -1;
    var bestDistance = thresholdBits + 1;
    for (var i = 0; i < representatives.length; i++) {
      final distance = hammingDistance(candidate.hash, representatives[i]);
      if (distance <= thresholdBits && distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0) {
      clusters[bestIndex].add(candidate.imageId);
    } else {
      clusters.add([candidate.imageId]);
      representatives.add(candidate.hash);
    }
  }

  return clusters.where((cluster) => cluster.length >= 2).toList();
}

/// Rebuilds look-alike groups from stored hashes, preserving custom names for
/// clusters that keep the same photos.
class GroupsService {
  GroupsService({required this.db});

  final DatabaseHelper db;
  final Uuid _uuid = const Uuid();

  Future<List<ImageGroup>> rebuild({int thresholdBits = 10}) async {
    final images = await db.listImages(limit: 2000);
    final candidates = <VisualCandidate>[];
    for (final image in images) {
      final hash = parseAhash(image.ahash);
      if (hash == null) continue;
      candidates.add(
        VisualCandidate(
          imageId: image.id,
          hash: hash,
          createdAt: image.createdAt,
        ),
      );
    }

    final clusters = clusterVisualCandidates(
      candidates,
      thresholdBits: thresholdBits,
    );
    clusters.sort((a, b) {
      final bySize = b.length.compareTo(a.length);
      if (bySize != 0) return bySize;
      return a.first.compareTo(b.first);
    });

    final oldGroups = await db.listGroups();
    final oldMembers = <String, Set<String>>{
      for (final group in oldGroups)
        group.id: group.images.map((image) => image.id).toSet(),
    };

    final usedNames = <String>{};
    final writes = <GroupWrite>[];
    final now = DateTime.now().millisecondsSinceEpoch;

    for (final ids in clusters) {
      String? reusedName;
      var bestOverlap = 0;
      for (final group in oldGroups) {
        if (usedNames.contains(group.name)) continue;
        final members = oldMembers[group.id] ?? const <String>{};
        final overlap = ids.where(members.contains).length;
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          reusedName = group.name;
        }
      }
      final name = reusedName ?? _nextName(usedNames);
      usedNames.add(name);
      writes.add(
        GroupWrite(id: _uuid.v4(), name: name, imageIds: ids, createdAt: now),
      );
    }

    await db.replaceGroups(writes);
    return db.listGroups();
  }

  String _nextName(Set<String> usedNames) {
    var index = 1;
    while (usedNames.contains('Group $index')) {
      index++;
    }
    return 'Group $index';
  }
}

/// Re-exported so callers do not need the model import just for typing.
typedef GroupImage = ImageRecord;
