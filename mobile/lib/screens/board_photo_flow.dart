import 'dart:async';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../models/study.dart';
import '../services/app_state.dart';
import '../services/board_notes.dart';
import '../theme/app_theme.dart';
import '../widgets/folio_ui.dart';
import 'study_screen.dart';

/// Returns the paths of the photos the student took or chose. Replaced in
/// tests, where there is no camera or gallery.
typedef BoardPhotoPicker = Future<List<String>> Function(bool camera);

Future<List<String>> _pick(bool camera) async {
  final picker = ImagePicker();
  // Shrunk on the phone: a board is still readable at this size and the
  // upload stays small on mobile data.
  if (camera) {
    final photo = await picker.pickImage(
      source: ImageSource.camera,
      maxWidth: 2000,
      maxHeight: 2000,
      imageQuality: 82,
    );
    return [if (photo != null) photo.path];
  }
  final photos = await picker.pickMultiImage(
    maxWidth: 2000,
    maxHeight: 2000,
    imageQuality: 82,
    limit: maxBoardPhotos,
  );
  return photos.map((photo) => photo.path).toList();
}

/// Photos of the lecture board, saved to a course and drafted into a note.
/// Asks for the course unless [spaceId] is given, then for the camera or the
/// gallery; the saving and reading carry on in the background.
Future<void> addBoardPhotosFlow(
  BuildContext context, {
  String? spaceId,
  BoardPhotoPicker picker = _pick,
}) async {
  final state = context.read<AppState>();
  final messenger = ScaffoldMessenger.of(context);
  if (state.studySpaces.isEmpty) {
    final create = await showDialog<bool>(
      context: context,
      builder:
          (dialog) => AlertDialog(
            title: const Text('Create a course first'),
            content: const Text(
              'Board photos are kept in a course, next to its other sources and notes.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialog),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(dialog, true),
                child: const Text('Create a course'),
              ),
            ],
          ),
    );
    if (create == true && context.mounted) await createStudySpaceFlow(context);
    return;
  }

  var space = state.studySpaces.where((s) => s.id == spaceId).firstOrNull;
  if (space == null && state.studySpaces.length == 1) {
    space = state.studySpaces.single;
  }
  space ??= await showModalBottomSheet<StudySpace>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder:
        (sheet) => ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(sheet).height * .7,
          ),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.only(bottom: 16),
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Text(
                  'Board photos for',
                  style: Theme.of(sheet).textTheme.titleLarge,
                ),
              ),
              for (final option in state.studySpaces)
                FolioRow(
                  title: option.name,
                  titleStyle: AppTheme.display(size: 17),
                  onTap: () => Navigator.pop(sheet, option),
                ),
            ],
          ),
        ),
  );
  if (space == null || !context.mounted) return;
  final chosen = space;

  final camera = await showModalBottomSheet<bool>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder:
        (sheet) => SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Board photos',
                  style: Theme.of(sheet).textTheme.titleLarge,
                ),
                const SizedBox(height: 4),
                Text(
                  'Saved in ${chosen.name}. Folio reads what is written and drafts a note for you to check.',
                  style: Theme.of(sheet).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                FolioRowGroup(
                  children: [
                    FolioRow(
                      icon: Icons.photo_camera_outlined,
                      title: 'Take a photo',
                      subtitle: 'Photograph the board or a page now',
                      onTap: () => Navigator.pop(sheet, true),
                    ),
                    FolioRow(
                      icon: Icons.photo_library_outlined,
                      title: 'Choose from gallery',
                      subtitle: 'Up to $maxBoardPhotos photos from one lecture',
                      onTap: () => Navigator.pop(sheet, false),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
  );
  if (camera == null) return;

  List<String> paths;
  try {
    paths = await picker(camera);
  } catch (_) {
    if (messenger.mounted) {
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            camera
                ? 'The camera could not be opened. Check that Folio may use it.'
                : 'Your photos could not be opened. Check that Folio may see them.',
          ),
        ),
      );
    }
    return;
  }
  if (paths.isEmpty) return;
  final extra = paths.length - maxBoardPhotos;
  if (extra > 0) paths = paths.take(maxBoardPhotos).toList();
  unawaited(
    state.addBoardPhotos(paths, chosen.id).catchError((Object _) => null),
  );
  if (!messenger.mounted) return;
  messenger.showSnackBar(
    SnackBar(
      content: Text(
        extra > 0
            ? 'Adding the first $maxBoardPhotos photos to ${chosen.name}. Add the rest as a second batch.'
            : 'Adding ${countLabel(paths.length, 'photo')} to ${chosen.name}. The draft note will appear in its notes.',
      ),
    ),
  );
}
