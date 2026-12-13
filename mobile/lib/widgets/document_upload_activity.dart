import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../models/document_upload.dart';
import '../services/app_state.dart';
import '../theme/app_theme.dart';

class DocumentUploadActivity extends StatelessWidget {
  const DocumentUploadActivity({super.key});

  @override
  Widget build(BuildContext context) {
    final uploads = context.select<AppState, List<DocumentUpload>>(
      (s) => s.documentUploads,
    );
    if (uploads.isEmpty) return const SizedBox.shrink();
    final state = context.read<AppState>();
    return Column(
      mainAxisSize: MainAxisSize.min,
      children:
          uploads.reversed
              .map(
                (upload) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Container(
                    padding: const EdgeInsets.fromLTRB(16, 8, 8, 12),
                    decoration: BoxDecoration(
                      color: AppColors.card,
                      border: Border.all(color: AppColors.line),
                      borderRadius: AppRadius.cardAll,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              upload.isRunning
                                  ? Icons.cloud_upload_outlined
                                  : upload.status == UploadStatus.ready
                                  ? Icons.check_circle_outline
                                  : Icons.info_outline,
                              size: 20,
                              color:
                                  upload.status == UploadStatus.failed
                                      ? AppColors.danger
                                      : AppColors.slate,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(
                                upload.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.ink,
                                ),
                              ),
                            ),
                            if (!upload.isRunning)
                              IconButton(
                                tooltip: 'Dismiss upload status',
                                onPressed:
                                    () =>
                                        state.dismissDocumentUpload(upload.id),
                                icon: const Icon(Icons.close, size: 20),
                              )
                            else
                              const SizedBox(height: 48),
                          ],
                        ),
                        Text(
                          upload.stage,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        if (upload.isRunning) ...[
                          const SizedBox(height: 8),
                          const LinearProgressIndicator(minHeight: 2),
                          const SizedBox(height: 8),
                          Text(
                            'You can keep using Folio.',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                        if (upload.status == UploadStatus.failed ||
                            upload.status == UploadStatus.needsReview)
                          TextButton(
                            onPressed:
                                () => state.retryDocumentUpload(upload.id),
                            child: Text(
                              upload.documentId == null
                                  ? 'Try again'
                                  : 'Retry summary',
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              )
              .toList(),
    );
  }
}

class DocumentUploadButton extends StatelessWidget {
  const DocumentUploadButton({super.key});

  @override
  Widget build(BuildContext context) {
    final uploads = context.select<AppState, List<DocumentUpload>>(
      (s) => s.documentUploads,
    );
    if (uploads.isEmpty) return const SizedBox.shrink();
    final running = uploads.where((u) => u.isRunning).length;
    return IconButton(
      tooltip:
          running > 0
              ? '${running == 1 ? '1 upload' : '$running uploads'} in progress'
              : 'Upload results',
      icon: Badge(
        label: Text('${running > 0 ? running : uploads.length}'),
        child: Icon(
          running > 0 ? Icons.cloud_upload_outlined : Icons.cloud_done_outlined,
        ),
      ),
      onPressed:
          () => showModalBottomSheet<void>(
            context: context,
            isScrollControlled: true,
            useSafeArea: true,
            showDragHandle: true,
            builder:
                (context) => DraggableScrollableSheet(
                  initialChildSize: 0.5,
                  minChildSize: 0.25,
                  maxChildSize: 0.9,
                  expand: false,
                  builder:
                      (_, controller) => ListView(
                        controller: controller,
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
                        children: [
                          Text(
                            'Uploads',
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          const SizedBox(height: 12),
                          const DocumentUploadActivity(),
                        ],
                      ),
                ),
          ),
    );
  }
}
