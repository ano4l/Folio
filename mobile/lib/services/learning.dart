// Concept naming shared with the web app (`conceptId` in
// `frontend/src/components/workspace/learning.ts`), so an attempt recorded
// here counts toward the same concept there.

const _accents = {
  'à': 'a',
  'á': 'a',
  'â': 'a',
  'ã': 'a',
  'ä': 'a',
  'å': 'a',
  'ā': 'a',
  'ç': 'c',
  'ć': 'c',
  'č': 'c',
  'è': 'e',
  'é': 'e',
  'ê': 'e',
  'ë': 'e',
  'ē': 'e',
  'ę': 'e',
  'ì': 'i',
  'í': 'i',
  'î': 'i',
  'ï': 'i',
  'ī': 'i',
  'ñ': 'n',
  'ń': 'n',
  'ò': 'o',
  'ó': 'o',
  'ô': 'o',
  'õ': 'o',
  'ö': 'o',
  'ø': 'o',
  'ō': 'o',
  'ù': 'u',
  'ú': 'u',
  'û': 'u',
  'ü': 'u',
  'ū': 'u',
  'ý': 'y',
  'ÿ': 'y',
  'š': 's',
  'ś': 's',
  'ž': 'z',
  'ź': 'z',
  'ż': 'z',
  'ł': 'l',
  'ß': 'ss',
};

String _plain(String text) {
  final lower = text.toLowerCase();
  final out = StringBuffer();
  for (final rune in lower.runes) {
    final char = String.fromCharCode(rune);
    // Combining marks left over from decomposed text are dropped.
    if (rune >= 0x300 && rune <= 0x36f) continue;
    out.write(_accents[char] ?? char);
  }
  return out.toString();
}

String _hash(String text) {
  var value = 0x811c9dc5;
  for (final unit in text.codeUnits) {
    value = ((value ^ unit) * 0x01000193) & 0xffffffff;
  }
  return value.toRadixString(36);
}

/// A stable lowercase, dash-separated slug for a topic name.
String conceptSlug(String name) {
  var slug = _plain(
    name,
  ).replaceAll(RegExp(r'[^a-z0-9]+'), '-').replaceAll(RegExp(r'^-+|-+$'), '');
  if (slug.length > 80) slug = slug.substring(0, 80);
  slug = slug.replaceAll(RegExp(r'-+$'), '');
  return slug.isEmpty ? 'c-${_hash(name.trim())}' : slug;
}

/// One thing a course expects you to understand.
class CourseConcept {
  const CourseConcept(this.id, this.name, {this.documentId});
  final String id, name;
  final String? documentId;
}

/// Concepts from a synced course record's `concepts` field.
List<CourseConcept> conceptsFromRecord(Object? concepts) => [
  for (final item in concepts is List ? concepts : const [])
    if (item is Map && '${item['name'] ?? ''}'.trim().isNotEmpty)
      CourseConcept(
        '${item['id'] ?? conceptSlug('${item['name']}')}',
        '${item['name']}'.trim(),
        documentId: item['documentId'] as String?,
      ),
];

/// The concept with the least evidence of understanding. Concepts with
/// recorded attempts rank by their mean score; concepts with none rank as
/// unknown (0.5), so a topic never tried is chosen before one answered well
/// but after one answered badly.
CourseConcept? weakestConcept(
  List<CourseConcept> concepts,
  Iterable<Map<String, dynamic>> attempts,
) {
  CourseConcept? best;
  var bestRank = double.infinity;
  var bestCount = 1 << 30;
  for (final concept in concepts) {
    final scores = [
      for (final a in attempts)
        if (a['conceptId'] == concept.id && a['score'] is num)
          (a['score'] as num).toDouble(),
    ];
    final rank =
        scores.isEmpty ? .5 : scores.reduce((a, b) => a + b) / scores.length;
    if (rank < bestRank || (rank == bestRank && scores.length < bestCount)) {
      best = concept;
      bestRank = rank;
      bestCount = scores.length;
    }
  }
  return best;
}
