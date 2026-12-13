import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:folio_mobile/screens/login_screen.dart';
import 'package:folio_mobile/services/app_state.dart';
import 'package:folio_mobile/theme/app_theme.dart';
import 'package:folio_mobile/widgets/folio_logo.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

void main() {
  setUp(() => GoogleFonts.config.allowRuntimeFetching = false);

  test('brand colours match the identity', () {
    expect(AppColors.acacia, const Color(0xFF172F2C));
    expect(AppColors.sage, const Color(0xFFC2D4B5));
    expect(AppColors.copper, const Color(0xFFD19A72));
    expect(AppColors.paper, const Color(0xFFF0ECE2));
    expect(AppColors.ink, const Color(0xFF222624));
    expect(AppColors.card, const Color(0xFFFAF8F2));
    expect(AppColors.line, const Color(0xFFDDD7C8));
    expect(AppTheme.light.colorScheme.primary, AppColors.acacia);
  });

  test('logo paths fit the 48 grid and the mark paints', () {
    final sage = FolioMarkPainter.sagePath().getBounds();
    final copper = FolioMarkPainter.copperPath().getBounds();
    expect(sage, const Rect.fromLTRB(7, 7, 42, 43));
    expect(copper.left, closeTo(12.3, .01));
    expect(copper.right, 23);
    expect(copper.bottom, 39);
  });

  testWidgets('sign-in shows the wordmark and both taglines', (tester) async {
    final state = AppState()..authStep = 'credentials';
    await tester.pumpWidget(
      ChangeNotifierProvider.value(
        value: state,
        child: MaterialApp(theme: AppTheme.light, home: const LoginScreen()),
      ),
    );
    await tester.pump();
    expect(find.bySemanticsLabel('folio.'), findsOneWidget);
    expect(
      find.bySemanticsLabel("Don't just learn. Understand."),
      findsOneWidget,
    );
    expect(find.text('BORN IN AFRICA. BUILT FOR THE CURIOUS.'), findsOneWidget);
    expect(find.byType(FolioMark), findsOneWidget);
  });
}
