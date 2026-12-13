import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../models/application.dart';
import '../services/app_state.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';

/// Applications, grouped by status, with the closing date and a control to
/// move one to another status. Applications saved on the web appear here.
class ApplicationsScreen extends StatelessWidget {
  const ApplicationsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    context.select<AppState, List<Object?>>((s) => [...s.applications]);
    final state = context.read<AppState>();
    final now = DateTime.now();
    final all = state.trackedApplications;
    return Scaffold(
      backgroundColor: AppColors.paper,
      appBar: AppBar(
        title: const Text('Applications'),
        actions: [
          IconButton(
            tooltip: 'Add application',
            onPressed: () => showAddApplicationSheet(context),
            icon: const Icon(Icons.add),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            if (all.isEmpty)
              FolioEmptyState(
                title: 'No applications yet',
                detail:
                    'Add one here, or save it on the web app and it appears here after a sync.',
                actions: [
                  FilledButton(
                    onPressed: () => showAddApplicationSheet(context),
                    child: const Text('Add application'),
                  ),
                ],
              ),
            for (final status in ApplicationStatus.all)
              if (all.any((a) => a.status == status)) ...[
                FolioSectionHeader(ApplicationStatus.label(status)),
                FolioRowGroup(
                  children: [
                    for (final application in all.where(
                      (a) => a.status == status,
                    ))
                      _ApplicationRow(application: application, now: now),
                  ],
                ),
              ],
          ],
        ),
      ),
    );
  }
}

/// "Closes 14 Dec 2026", or "Closed" once past, or empty with no date.
String closingLabel(TrackedApplication a, DateTime now) {
  final date = DateTime.tryParse(a.closing);
  if (date == null) return 'No closing date';
  final text = DateFormat('d MMM yyyy').format(date);
  return (a.daysToClose(now) ?? 0) < 0 ? 'Closed $text' : 'Closes $text';
}

class _ApplicationRow extends StatelessWidget {
  const _ApplicationRow({required this.application, required this.now});
  final TrackedApplication application;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final soon = application.closesWithin(7, now);
    return FolioRow(
      title:
          application.role.isEmpty
              ? application.organisation
              : '${application.role} · ${application.organisation}',
      subtitle: ApplicationType.label(application.type),
      semanticLabel: 'Move ${application.role} to another status',
      trailing: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Text(
            closingLabel(application, now),
            style: AppTheme.mono(
              size: 11,
              color: soon ? AppColors.amber : AppColors.slate,
              weight: soon ? FontWeight.w500 : FontWeight.w400,
            ),
          ),
          const SizedBox(height: 2),
          const Icon(Icons.swap_vert, size: 18, color: AppColors.muted),
        ],
      ),
      onTap: () => _showMoveSheet(context, application),
    );
  }
}

Future<void> _showMoveSheet(
  BuildContext context,
  TrackedApplication application,
) {
  final state = context.read<AppState>();
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder:
        (sheet) => SafeArea(
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                  child: Text(
                    'Move ${application.organisation} to',
                    style: Theme.of(sheet).textTheme.titleLarge,
                  ),
                ),
                for (final status in ApplicationStatus.all)
                  ListTile(
                    title: Text(ApplicationStatus.label(status)),
                    trailing:
                        status == application.status
                            ? const Icon(Icons.check, color: AppColors.acacia)
                            : null,
                    selected: status == application.status,
                    selectedTileColor: AppColors.tealLight,
                    onTap: () {
                      state.moveApplication(application.id, status);
                      Navigator.pop(sheet);
                    },
                  ),
              ],
            ),
          ),
        ),
  );
}

/// Asks for organisation, role, type and closing date, and saves the result.
Future<void> showAddApplicationSheet(BuildContext context) {
  final state = context.read<AppState>();
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder:
        (sheet) => Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.viewInsetsOf(sheet).bottom,
          ),
          child: _AddApplicationForm(
            onSave: (organisation, role, type, closing) {
              state.addApplication(
                organisation: organisation,
                role: role,
                type: type,
                closing: closing,
              );
              Navigator.pop(sheet);
            },
          ),
        ),
  );
}

class _AddApplicationForm extends StatefulWidget {
  const _AddApplicationForm({required this.onSave});
  final void Function(
    String organisation,
    String role,
    String type,
    String closing,
  )
  onSave;

  @override
  State<_AddApplicationForm> createState() => _AddApplicationFormState();
}

class _AddApplicationFormState extends State<_AddApplicationForm> {
  final _organisation = TextEditingController();
  final _role = TextEditingController();
  String _type = 'job';
  DateTime? _closing;
  String? _error;

  @override
  void dispose() {
    _organisation.dispose();
    _role.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _closing ?? now,
      firstDate: DateTime(now.year - 1),
      lastDate: DateTime(now.year + 3),
    );
    if (picked != null) setState(() => _closing = picked);
  }

  void _save() {
    if (_organisation.text.trim().isEmpty || _role.text.trim().isEmpty) {
      setState(() => _error = 'Enter the organisation and the role.');
      return;
    }
    final date = _closing;
    widget.onSave(
      _organisation.text,
      _role.text,
      _type,
      date == null ? '' : DateFormat('yyyy-MM-dd').format(date),
    );
  }

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Add application',
          style: Theme.of(context).textTheme.headlineSmall,
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _organisation,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(labelText: 'Organisation'),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _role,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(labelText: 'Role'),
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(
          initialValue: _type,
          decoration: const InputDecoration(labelText: 'Type'),
          items: [
            for (final type in ApplicationType.all)
              DropdownMenuItem(
                value: type,
                child: Text(ApplicationType.label(type)),
              ),
          ],
          onChanged: (value) => setState(() => _type = value ?? 'job'),
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: _pickDate,
          icon: const Icon(Icons.event_outlined),
          label: Text(
            _closing == null
                ? 'Closing date'
                : 'Closes ${DateFormat('d MMM yyyy').format(_closing!)}',
          ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              _error!,
              style: const TextStyle(color: AppColors.danger, fontSize: 13),
            ),
          ),
        const SizedBox(height: 16),
        FilledButton(onPressed: _save, child: const Text('Save application')),
      ],
    ),
  );
}
