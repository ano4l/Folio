import 'package:share_plus/share_plus.dart';
import '../services/study_export.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';
import 'package:provider/provider.dart';
import '../services/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';

/// Sign-in protection rows, shown in the Me tab.
class SecuritySettings extends StatelessWidget {
  const SecuritySettings({super.key});

  @override
  Widget build(BuildContext context) {
    context.select<AppState, (bool, bool)>(
      (s) => (s.biometricEnabled, s.biometricAvailable),
    );
    final state = context.read<AppState>();
    return FolioRowGroup(
      children: [
        const FolioRow(
          icon: Icons.pin_outlined,
          title: 'Multi-factor authentication',
          subtitle: 'A 6-digit code is required at sign-in',
          trailing: Text(
            'Required',
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: AppColors.slate,
            ),
          ),
        ),
        FolioRow(
          icon: Icons.fingerprint,
          title: 'Biometric unlock',
          subtitle:
              state.biometricAvailable
                  ? 'Device face or fingerprint. Not an account passkey.'
                  : 'No face or fingerprint is set up on this device.',
          trailing: Switch(
            value: state.biometricEnabled,
            onChanged:
                state.biometricAvailable
                    ? (value) => _changeBiometric(context, state, value)
                    : null,
          ),
        ),
      ],
    );
  }

  Future<void> _changeBiometric(
    BuildContext context,
    AppState state,
    bool enabled,
  ) async {
    if (!enabled) {
      await state.setBiometricEnabled(false);
      return;
    }
    try {
      final verified = await LocalAuthentication().authenticate(
        localizedReason: 'Confirm your identity to enable biometric app lock',
        options: const AuthenticationOptions(
          biometricOnly: true,
          stickyAuth: true,
          useErrorDialogs: true,
        ),
      );
      if (verified) {
        await state.setBiometricEnabled(true);
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Biometric app lock enabled.')),
          );
        }
      }
    } on PlatformException {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Biometric verification was not completed.'),
          ),
        );
      }
    }
  }
}

/// The searchable activity log for this account on this device.
class ActivityScreen extends StatefulWidget {
  const ActivityScreen({super.key});
  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  String _query = '';
  String? _category;

  static const _categories = [
    'Access',
    'AI Queries',
    'Security',
    'Document',
    'Study',
  ];

  Future<void> _exportActivity(AppState state) async {
    String csv(String text) {
      final safe = RegExp(r'^\s*[=+\-@]').hasMatch(text) ? "'$text" : text;
      return '"${safe.replaceAll('"', '""')}"';
    }

    final lines = [
      'Time,Actor,Action,Detail,Category',
      ...state.auditLogs.map(
        (log) => [
          log.time,
          log.actor,
          log.action,
          log.detail,
          log.category,
        ].map(csv).join(','),
      ),
    ];
    try {
      final path = await StudyExport.textFile(lines.join('\r\n'), 'csv');
      if (!mounted) return;
      final box = context.findRenderObject() as RenderBox;
      await Share.shareXFiles(
        [XFile(path, mimeType: 'text/csv')],
        subject: 'Folio device activity',
        sharePositionOrigin: box.localToGlobal(Offset.zero) & box.size,
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Activity export could not finish.')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>((s) => [...s.auditLogs]);
    final state = context.read<AppState>();
    final theme = Theme.of(context);
    final logs =
        state.auditLogs
            .where(
              (log) =>
                  (_category == null || log.category == _category) &&
                  '${log.action} ${log.detail} ${log.actor}'
                      .toLowerCase()
                      .contains(_query),
            )
            .toList();
    final headers = <Widget>[
      Text(
        'The last 300 events saved for your account on this device. This is not a complete or tamper-proof audit ledger.',
        style: theme.textTheme.bodySmall,
      ),
      const SizedBox(height: 12),
      TextField(
        decoration: const InputDecoration(
          hintText: 'Search activity',
          prefixIcon: Icon(Icons.search),
        ),
        onChanged: (v) => setState(() => _query = v.trim().toLowerCase()),
      ),
      const SizedBox(height: 4),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            ChoiceChip(
              label: const Text('All'),
              selected: _category == null,
              onSelected: (_) => setState(() => _category = null),
            ),
            for (final category in _categories)
              Padding(
                padding: const EdgeInsets.only(left: 8),
                child: ChoiceChip(
                  label: Text(category),
                  selected: _category == category,
                  onSelected:
                      (selected) => setState(
                        () => _category = selected ? category : null,
                      ),
                ),
              ),
          ],
        ),
      ),
      const SizedBox(height: 8),
      if (state.auditLogs.isEmpty)
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 16),
          child: Text(
            'Your document, study and assistant activity will appear here.',
          ),
        )
      else if (logs.isEmpty)
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 16),
          child: Text('No activity matches this search.'),
        )
      else
        const Divider(height: 1),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Activity'),
        actions: [
          IconButton(
            tooltip: 'Export device activity',
            onPressed:
                state.auditLogs.isEmpty ? null : () => _exportActivity(state),
            icon: const Icon(Icons.ios_share, size: 20),
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: ListView.builder(
        keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
        itemCount: headers.length + logs.length,
        itemBuilder: (context, index) {
          if (index < headers.length) return headers[index];
          final log = logs[index - headers.length];
          return DecoratedBox(
            decoration: const BoxDecoration(
              border: Border(bottom: BorderSide(color: AppColors.line)),
            ),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    log.action,
                    style: const TextStyle(
                      fontSize: 15,
                      height: 1.3,
                      fontWeight: FontWeight.w500,
                      color: AppColors.ink,
                    ),
                  ),
                  if (log.detail.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(log.detail, style: theme.textTheme.bodySmall),
                  ],
                  const SizedBox(height: 2),
                  Text(
                    '${log.category} · ${log.time} · ${log.actor}',
                    style: const TextStyle(
                      fontSize: 12,
                      height: 1.3,
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
