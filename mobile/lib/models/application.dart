/// An `application` record as the web app stores it. The phone keeps the whole
/// JSON map and only changes the fields it edits, so nothing it does not
/// understand (requirements, kit, notes, advert text) is lost.
abstract final class ApplicationStatus {
  static const saved = 'saved',
      applying = 'applying',
      applied = 'applied',
      assessment = 'assessment',
      interview = 'interview',
      offer = 'offer',
      closed = 'closed';

  /// Board order, earliest stage first.
  static const all = [
    saved,
    applying,
    applied,
    assessment,
    interview,
    offer,
    closed,
  ];

  static const labels = {
    saved: 'Saved',
    applying: 'Applying',
    applied: 'Applied',
    assessment: 'Assessment',
    interview: 'Interview',
    offer: 'Offer',
    closed: 'Closed',
  };

  /// Statuses where the closing date still matters: not yet submitted.
  static const open = {saved, applying};

  static String label(String status) => labels[status] ?? status;
}

abstract final class ApplicationType {
  static const all = [
    'job',
    'internship',
    'graduate',
    'learnership',
    'bursary',
  ];
  static const labels = {
    'job': 'Job',
    'internship': 'Internship',
    'graduate': 'Graduate programme',
    'learnership': 'Learnership',
    'bursary': 'Bursary',
  };
  static String label(String type) => labels[type] ?? type;
}

class TrackedApplication {
  TrackedApplication(this.data);
  final Map<String, dynamic> data;

  String get id => '${data['id']}';
  String get organisation => '${data['organisation'] ?? ''}';
  String get role => '${data['role'] ?? ''}';
  String get type => '${data['type'] ?? 'job'}';
  String get status => '${data['status'] ?? ApplicationStatus.saved}';

  /// Closing date as `YYYY-MM-DD`, or empty.
  String get closing => '${data['closing'] ?? ''}';

  /// Whole days from [now] to the closing date: negative once it has passed,
  /// null when there is no valid date.
  int? daysToClose(DateTime now) {
    final date = DateTime.tryParse(closing);
    if (date == null) return null;
    return DateTime.utc(
      date.year,
      date.month,
      date.day,
    ).difference(DateTime.utc(now.year, now.month, now.day)).inDays;
  }

  /// Closing within [days] days, still counting today, and not yet submitted.
  bool closesWithin(int days, DateTime now) {
    final left = daysToClose(now);
    return ApplicationStatus.open.contains(status) &&
        left != null &&
        left >= 0 &&
        left <= days;
  }
}

/// A new application with the fields the web app requires.
Map<String, dynamic> newApplicationRecord({
  required String id,
  required String organisation,
  required String role,
  required String type,
  String closing = '',
  required DateTime now,
}) {
  final at = now.toUtc().toIso8601String();
  return {
    'id': id,
    'organisation': organisation.trim(),
    'role': role.trim(),
    'type': type,
    'status': ApplicationStatus.saved,
    if (closing.isNotEmpty) 'closing': closing,
    'requirements': <String>[],
    'kit': <Map<String, dynamic>>[],
    'history': [
      {'status': ApplicationStatus.saved, 'at': at},
    ],
    'createdAt': at,
    'updatedAt': at,
  };
}
