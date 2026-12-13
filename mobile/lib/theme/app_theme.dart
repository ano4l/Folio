import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Light-mode design tokens, shared with the web workspace. Screens read these
/// directly, so every colour in the app is defined in this file.
class AppColors {
  /// Brand colours. Deep Acacia is the brand surface, primary button and
  /// navigation bar; Living Sage marks selection, soft fills and progress;
  /// African Copper is for deadlines and the single emphasised word.
  static const acacia = Color(0xFF172F2C);
  static const sage = Color(0xFFC2D4B5);
  static const copper = Color(0xFFD19A72);
  static const archive = Color(0xFFF0ECE2);
  static const obsidian = Color(0xFF222624);

  /// Primary text.
  static const ink = obsidian;

  /// Secondary text and quiet icons.
  static const slate = Color(0xFF4C524E);

  /// Muted text: metadata, placeholders, disabled labels.
  static const muted = Color(0xFF6F756F);

  /// App canvas behind every screen.
  static const paper = archive;

  /// Cards, sheets, dialogs and inputs.
  static const card = Color(0xFFFAF8F2);

  /// Recessed surface: icon wells, selected rows, tracks.
  static const subtle = Color(0xFFE8E4D7);

  /// Hairline border, and the stronger one for controls.
  static const line = Color(0xFFDDD7C8), lineStrong = Color(0xFFC6BFAC);

  /// Accent. Marks the primary action and the current selection only. The
  /// legacy names still read as the accent so every screen follows the brand.
  static const teal = acacia,
      tealAccent = Color(0xFF0F211F),
      tealLight = Color(0xFFDCE6D2);

  /// Copper is reserved for deadlines. [amber] is the copper tone used for
  /// small text on light surfaces, where the brand copper is too pale to read.
  static const amber = Color(0xFF9A5B30), amberLight = Color(0xFFF5E8DD);
  static const warning = amber, warningLight = amberLight;

  static const danger = Color(0xFFB3432D),
      dangerLight = Color(0xFFFBE9E5),
      success = Color(0xFF2F6B3F),
      successLight = Color(0xFFE3EFE0);
}

/// The three corner radii of the design language. Chips use a stadium shape.
abstract final class AppRadius {
  static const control = 8.0, card = 12.0;
  static const controlAll = BorderRadius.all(Radius.circular(control));
  static const cardAll = BorderRadius.all(Radius.circular(card));
  static const sheetTop = BorderRadius.vertical(top: Radius.circular(card));
}

/// One complete colour set. [light] mirrors [AppColors]; [dark] holds the web
/// dark tokens so a dark theme can be built from the same component styles.
@immutable
class FolioPalette {
  const FolioPalette({
    required this.brightness,
    required this.canvas,
    required this.surface,
    required this.subtle,
    required this.border,
    required this.borderStrong,
    required this.text,
    required this.textSecondary,
    required this.textMuted,
    required this.accent,
    required this.accentPressed,
    required this.accentSoft,
    required this.onAccent,
    required this.amber,
    required this.amberSoft,
    required this.danger,
    required this.dangerSoft,
    required this.success,
    required this.successSoft,
  });

  final Brightness brightness;
  final Color canvas, surface, subtle, border, borderStrong;
  final Color text, textSecondary, textMuted;
  final Color accent, accentPressed, accentSoft, onAccent;
  final Color amber, amberSoft, danger, dangerSoft, success, successSoft;

  static const light = FolioPalette(
    brightness: Brightness.light,
    canvas: AppColors.paper,
    surface: AppColors.card,
    subtle: AppColors.subtle,
    border: AppColors.line,
    borderStrong: AppColors.lineStrong,
    text: AppColors.ink,
    textSecondary: AppColors.slate,
    textMuted: AppColors.muted,
    accent: AppColors.teal,
    accentPressed: AppColors.tealAccent,
    accentSoft: AppColors.tealLight,
    onAccent: AppColors.card,
    amber: AppColors.amber,
    amberSoft: AppColors.amberLight,
    danger: AppColors.danger,
    dangerSoft: AppColors.dangerLight,
    success: AppColors.success,
    successSoft: AppColors.successLight,
  );

  /// Canvas, surfaces, text and accent are the web dark tokens. The strong
  /// border, pressed accent and status colours are not specified for dark on
  /// the web yet and are derived here; confirm them before shipping dark.
  static const dark = FolioPalette(
    brightness: Brightness.dark,
    canvas: Color(0xFF0F1115),
    surface: Color(0xFF16191F),
    subtle: Color(0xFF1C2028),
    border: Color(0xFF272C36),
    borderStrong: Color(0xFF363C48),
    text: Color(0xFFECEEF2),
    textSecondary: Color(0xFFA9B0BD),
    textMuted: Color(0xFF7B8392),
    accent: Color(0xFF3DB8AC),
    accentPressed: Color(0xFF2FA196),
    accentSoft: Color(0xFF12302E),
    onAccent: Color(0xFF0F1115),
    amber: Color(0xFFE0A458),
    amberSoft: Color(0xFF33270F),
    danger: Color(0xFFE5826E),
    dangerSoft: Color(0xFF3A1C16),
    success: Color(0xFF5FBF73),
    successSoft: Color(0xFF16301C),
  );
}

class AppTheme {
  /// Instrument Serif, regular weight only, for page titles, headlines and
  /// course names. It sets small, so sizes are scaled up a little.
  static TextStyle display({
    double size = 22,
    Color color = AppColors.ink,
    bool italic = false,
  }) => GoogleFonts.instrumentSerif(
    fontSize: size * 1.12,
    fontWeight: FontWeight.w400,
    fontStyle: italic ? FontStyle.italic : FontStyle.normal,
    color: color,
    height: 1.15,
  );

  /// IBM Plex Mono for data labels: dates, codes, counts.
  static TextStyle mono({
    double size = 12,
    Color color = AppColors.slate,
    FontWeight weight = FontWeight.w400,
    double letterSpacing = 0,
  }) => GoogleFonts.ibmPlexMono(
    fontSize: size,
    fontWeight: weight,
    color: color,
    letterSpacing: letterSpacing,
    height: 1.3,
  );

  /// The UI typeface, defined once. The font files are bundled in
  /// assets/fonts (runtime fetching is disabled), so changing family means
  /// bundling its Regular, Medium, SemiBold and Bold files as well.
  static TextStyle ui({
    double size = 15,
    FontWeight weight = FontWeight.w400,
    Color color = AppColors.ink,
    double height = 1.4,
    double letterSpacing = 0,
  }) => GoogleFonts.dmSans(
    fontSize: size,
    fontWeight: weight,
    color: color,
    height: height,
    letterSpacing: letterSpacing,
  );

  static TextTheme _uiTextTheme(TextTheme base) =>
      GoogleFonts.dmSansTextTheme(base);

  static final ThemeData _light = _build(FolioPalette.light);
  static ThemeData get light =>
      _light.copyWith(platform: defaultTargetPlatform);

  /// Built from the same component styles as [light]. It is not passed to
  /// MaterialApp yet: screens still read the static light [AppColors], so
  /// those call sites must take their colours from the theme first.
  static final ThemeData _dark = _build(FolioPalette.dark);
  static ThemeData get dark => _dark.copyWith(platform: defaultTargetPlatform);

  static ThemeData _build(FolioPalette p) {
    final scheme = ColorScheme(
      brightness: p.brightness,
      primary: p.accent,
      onPrimary: p.onAccent,
      primaryContainer: p.accentSoft,
      onPrimaryContainer: p.text,
      secondary: p.accent,
      onSecondary: p.onAccent,
      secondaryContainer: p.accentSoft,
      onSecondaryContainer: p.text,
      tertiary: p.amber,
      onTertiary: p.onAccent,
      tertiaryContainer: p.amberSoft,
      onTertiaryContainer: p.amber,
      error: p.danger,
      onError: p.onAccent,
      errorContainer: p.dangerSoft,
      onErrorContainer: p.danger,
      surface: p.surface,
      onSurface: p.text,
      onSurfaceVariant: p.textSecondary,
      surfaceContainerLowest: p.surface,
      surfaceContainerLow: p.subtle,
      surfaceContainer: p.subtle,
      surfaceContainerHigh: p.subtle,
      surfaceContainerHighest: p.border,
      outline: p.borderStrong,
      outlineVariant: p.border,
      inverseSurface: p.text,
      onInverseSurface: p.canvas,
      inversePrimary: p.accentSoft,
      surfaceTint: Colors.transparent,
    );
    final base = ThemeData(
      useMaterial3: true,
      // Share Android's metrics and ink treatment without changing the real
      // platform (iOS still needs native editing and back-swipe behavior).
      typography: Typography.material2021(platform: TargetPlatform.android),
      visualDensity: VisualDensity.standard,
      splashFactory: InkRipple.splashFactory,
      colorScheme: scheme,
      scaffoldBackgroundColor: p.canvas,
      canvasColor: p.surface,
    );

    // Type scale: 12, 13, 15 (body), 17 (section), 22 (screen), 28 (rare).
    TextStyle type(
      double size,
      FontWeight weight,
      Color color, {
      double height = 1.4,
      double spacing = 0,
    }) => ui(
      size: size,
      weight: weight,
      color: color,
      height: height,
      letterSpacing: spacing,
    );
    final rare = display(size: 28, color: p.text);
    final screen = display(size: 24, color: p.text);
    final section = type(17, FontWeight.w600, p.text, height: 1.3);
    final button = type(15, FontWeight.w600, p.text, height: 1.2);
    final textTheme = _uiTextTheme(base.textTheme).copyWith(
      displayLarge: rare,
      displayMedium: rare,
      displaySmall: rare,
      headlineLarge: rare,
      headlineMedium: screen,
      headlineSmall: section,
      titleLarge: section,
      titleMedium: type(15, FontWeight.w600, p.text),
      titleSmall: type(13, FontWeight.w600, p.text),
      bodyLarge: type(15, FontWeight.w400, p.text, height: 1.5),
      bodyMedium: type(15, FontWeight.w400, p.textSecondary, height: 1.5),
      bodySmall: type(13, FontWeight.w400, p.textSecondary, height: 1.45),
      labelLarge: button,
      labelMedium: type(13, FontWeight.w600, p.textSecondary),
      labelSmall: type(12, FontWeight.w600, p.textMuted),
    );

    final hairline = BorderSide(color: p.border);
    final controlShape = RoundedRectangleBorder(
      borderRadius: AppRadius.controlAll,
    );
    final cardShape = RoundedRectangleBorder(
      borderRadius: AppRadius.cardAll,
      side: hairline,
    );
    // The accent darkens when pressed instead of gaining elevation.
    final accentFill = WidgetStateProperty.resolveWith<Color?>((states) {
      if (states.contains(WidgetState.disabled)) return p.border;
      if (states.contains(WidgetState.pressed)) return p.accentPressed;
      return p.accent;
    });
    final onAccentFill = WidgetStateProperty.resolveWith<Color?>(
      (states) =>
          states.contains(WidgetState.disabled) ? p.textMuted : p.onAccent,
    );
    OutlineInputBorder inputBorder(Color color, [double width = 1]) =>
        OutlineInputBorder(
          borderRadius: AppRadius.controlAll,
          borderSide: BorderSide(color: color, width: width),
        );

    return base.copyWith(
      textTheme: textTheme,
      dividerColor: p.border,
      dividerTheme: DividerThemeData(color: p.border, thickness: 1, space: 1),
      appBarTheme: AppBarTheme(
        centerTitle: false,
        backgroundColor: p.canvas,
        foregroundColor: p.text,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        shape: Border(bottom: hairline),
        titleTextStyle: display(size: 20, color: p.text),
      ),
      listTileTheme: ListTileThemeData(
        minTileHeight: 56,
        minVerticalPadding: 8,
        horizontalTitleGap: 12,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16),
        iconColor: p.textSecondary,
        titleTextStyle: type(15, FontWeight.w500, p.text),
        subtitleTextStyle: type(13, FontWeight.w400, p.textSecondary),
        leadingAndTrailingTextStyle: type(13, FontWeight.w500, p.textSecondary),
      ),
      cardTheme: CardThemeData(
        color: p.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: const EdgeInsets.only(bottom: 8),
        shape: cardShape,
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: p.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        shape: cardShape,
        titleTextStyle: section,
        contentTextStyle: textTheme.bodyMedium,
      ),
      datePickerTheme: DatePickerThemeData(
        backgroundColor: p.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        shape: cardShape,
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: p.surface,
        modalBackgroundColor: p.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        modalElevation: 0,
        dragHandleColor: p.borderStrong,
        shape: const RoundedRectangleBorder(borderRadius: AppRadius.sheetTop),
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: p.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        shape: cardShape,
        textStyle: textTheme.bodyLarge,
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: p.text,
        elevation: 0,
        contentTextStyle: type(13, FontWeight.w500, p.canvas),
        actionTextColor: p.accentSoft,
        shape: controlShape,
      ),
      tooltipTheme: TooltipThemeData(
        decoration: BoxDecoration(
          color: p.text,
          borderRadius: AppRadius.controlAll,
        ),
        textStyle: type(12, FontWeight.w500, p.canvas),
      ),
      badgeTheme: BadgeThemeData(backgroundColor: p.text, textColor: p.canvas),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(minimumSize: const Size(48, 48)),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: ButtonStyle(
          backgroundColor: accentFill,
          foregroundColor: onAccentFill,
          elevation: const WidgetStatePropertyAll(0),
          minimumSize: const WidgetStatePropertyAll(Size(48, 44)),
          shape: WidgetStatePropertyAll(controlShape),
          textStyle: WidgetStatePropertyAll(button),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ButtonStyle(
          backgroundColor: accentFill,
          foregroundColor: onAccentFill,
          elevation: const WidgetStatePropertyAll(0),
          minimumSize: const WidgetStatePropertyAll(Size(double.infinity, 48)),
          shape: WidgetStatePropertyAll(controlShape),
          textStyle: WidgetStatePropertyAll(button),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: p.text,
          minimumSize: const Size(48, 44),
          side: BorderSide(color: p.borderStrong),
          shape: controlShape,
          textStyle: button,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: p.accent,
          minimumSize: const Size(48, 44),
          shape: controlShape,
          textStyle: button,
        ),
      ),
      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: p.accent,
        foregroundColor: p.onAccent,
        elevation: 0,
        focusElevation: 0,
        hoverElevation: 0,
        highlightElevation: 0,
        shape: controlShape,
        extendedTextStyle: button,
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(
          shape: WidgetStatePropertyAll(controlShape),
          side: WidgetStatePropertyAll(BorderSide(color: p.borderStrong)),
          textStyle: WidgetStatePropertyAll(type(13, FontWeight.w600, p.text)),
          backgroundColor: WidgetStateProperty.resolveWith(
            (states) =>
                states.contains(WidgetState.selected)
                    ? p.accentSoft
                    : p.surface,
          ),
          foregroundColor: WidgetStateProperty.resolveWith(
            (states) =>
                states.contains(WidgetState.selected)
                    ? p.accentPressed
                    : p.textSecondary,
          ),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: p.surface,
        selectedColor: p.accentSoft,
        surfaceTintColor: Colors.transparent,
        side: hairline,
        shape: const StadiumBorder(),
        elevation: 0,
        pressElevation: 0,
        checkmarkColor: p.accent,
        labelStyle: type(13, FontWeight.w500, p.text),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStatePropertyAll(p.surface),
        trackColor: WidgetStateProperty.resolveWith(
          (states) =>
              states.contains(WidgetState.selected) ? p.accent : p.borderStrong,
        ),
        trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      ),
      expansionTileTheme: ExpansionTileThemeData(
        shape: const Border(),
        collapsedShape: const Border(),
        iconColor: p.textSecondary,
        collapsedIconColor: p.textSecondary,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: p.surface,
        labelStyle: type(15, FontWeight.w400, p.textMuted),
        hintStyle: type(15, FontWeight.w400, p.textMuted),
        prefixIconColor: p.textMuted,
        suffixIconColor: p.textSecondary,
        border: inputBorder(p.border),
        enabledBorder: inputBorder(p.border),
        disabledBorder: inputBorder(p.border),
        focusedBorder: inputBorder(p.accent, 1.5),
        errorBorder: inputBorder(p.danger),
        focusedErrorBorder: inputBorder(p.danger, 1.5),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 12,
          vertical: 12,
        ),
      ),
      textSelectionTheme: TextSelectionThemeData(
        cursorColor: p.accent,
        selectionColor: p.accentSoft,
        selectionHandleColor: p.accent,
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(
        color: p.accent,
        linearTrackColor: p.border,
      ),
    );
  }
}
