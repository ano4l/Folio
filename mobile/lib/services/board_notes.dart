/// Board photos: pictures of a lecture board, slide or handwritten page that
/// are saved to a course and read into a draft note. Mirrors the web app's
/// `board.ts`, so a note reads the same wherever it was made.
library;

const maxBoardPhotos = 6;
const boardPhotoCategory = 'Board Photo';

/// One photo that was read. [note] is Markdown.
class BoardPart {
  const BoardPart({
    required this.documentId,
    required this.documentTitle,
    required this.title,
    required this.note,
    this.unclear = 0,
  });
  final String documentId, documentTitle, title, note;
  final int unclear;
}

/// What the server read from one stored photo.
class BoardReading {
  const BoardReading({
    required this.title,
    required this.note,
    required this.documentTitle,
    this.unclear = 0,
  });
  final String title, note, documentTitle;
  final int unclear;
}

/// What the library shows for a photo until it has been read.
String photoTitle(String dateLabel, int index, int count) =>
    'Board photo, $dateLabel${count > 1 ? ' (${index + 1} of $count)' : ''}';

String _demote(String markdown) => markdown.replaceAllMapped(
  RegExp(r'^(#{1,5})(?=\s)', multiLine: true),
  (match) => '${match[1]}#',
);

/// One note from the photos of a lecture, in the order they were added. It
/// opens by saying where it came from and that it needs checking.
({String title, String text}) boardNote(
  List<BoardPart> parts,
  String dateLabel,
) {
  final unclear = parts.fold<int>(0, (total, part) => total + part.unclear);
  final single = parts.length == 1;
  final photos = single ? 'a board photo' : '${parts.length} board photos';
  final caution =
      unclear > 0
          ? '$unclear ${unclear == 1 ? 'place' : 'places'} it could not read ${unclear == 1 ? 'is' : 'are'} marked [unclear].'
          : 'Handwriting can be misread.';
  final lead =
      '> Drafted by Folio from $photos added on $dateLabel. $caution Check it against the ${single ? 'photo' : 'photos'}.';
  final body =
      single
          ? parts.single.note
          : [
            for (var index = 0; index < parts.length; index++)
              '## Photo ${index + 1}${parts[index].title.isEmpty ? '' : ': ${parts[index].title}'}\n\n${_demote(parts[index].note)}',
          ].join('\n\n');
  final titled = parts.where((part) => part.title.isNotEmpty).firstOrNull;
  return (
    title: titled?.title ?? 'Board notes, $dateLabel',
    text: '$lead\n\n$body',
  );
}
