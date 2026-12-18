import 'package:flutter/material.dart';

import '../api.dart';
import '../main.dart';
import '../palette.dart';
import '../stores.dart';
import '../widgets.dart';
import 'home_screen.dart' show openBook, openMangaRecord;
import 'shell.dart' show openPlayer;

/// Library: books saved on the phone for listening offline, every shelf with its count, and manga.
class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key});

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  final _open = <String>{'reading'};

  static const _shelves = [
    ('reading', BkIcons.openBook, Dn.gold, Dn.goldSoft),
    ('want', BkIcons.bookmark, Dn.violet, Dn.violetSoft),
    ('read', BkIcons.check, Dn.ok, Color(0x245FD3A0)),
    ('library', BkIcons.library, Dn.text2, Dn.ink3),
  ];

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final stores = Stores.of(context);
    return SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: Listenable.merge([scope.downloads, scope.player, stores.shelf, stores.manga]),
        builder: (context, _) {
          final downloads = scope.downloads;
          final saved = downloads.downloaded();
          final manga = stores.manga.records;
          return RefreshIndicator(
            onRefresh: stores.shelf.load,
            color: Dn.gold,
            backgroundColor: Dn.ink2,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.paddingOf(context).bottom + 16),
              children: [
                Rise(
                  child: Semantics(
                    header: true,
                    child: Text('Library', style: display(32, color: Dn.text)),
                  ),
                ),
                const SizedBox(height: 4),
                Rise(
                  index: 1,
                  child: Text('Your shelves, downloads and manga.', style: sans(14, color: Dn.text2)),
                ),
                const SizedBox(height: 24),
                Rise(
                  index: 2,
                  child: Row(
                    children: [
                      const Expanded(child: Eyebrow('Downloads', header: true)),
                      if (saved.isNotEmpty)
                        Text(
                          fileSize(saved.fold<int>(0, (sum, d) => sum + downloads.bytes(d.book.id))),
                          style: sans(12, weight: FontWeight.w700, color: Dn.text3),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                if (saved.isEmpty)
                  Rise(
                    index: 2,
                    child: Panel(
                      child: Row(
                        children: [
                          const BkIcon(BkIcons.download, size: 22, color: Dn.violet),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              'Nothing downloaded yet. Open a book with an audiobook and switch on “Download for offline” to listen without a connection.',
                              style: sans(13, color: Dn.text2, height: 1.45),
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                else
                  for (final (i, d) in saved.indexed)
                    Padding(
                      padding: EdgeInsets.only(top: i == 0 ? 0 : 10),
                      child: Rise(
                        index: 2 + i,
                        child: _DownloadCard(detail: d),
                      ),
                    ),
                const SizedBox(height: 28),
                Rise(index: 3, child: const Eyebrow('Shelves', header: true)),
                const SizedBox(height: 10),
                Rise(
                  index: 3,
                  child: Container(
                    decoration: BoxDecoration(
                      color: Dn.ink1,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: Dn.line),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: Column(
                      children: [
                        for (final (status, icon, color, tint) in _shelves)
                          _ShelfRow(
                            name: shelfNames[status]!,
                            icon: icon,
                            color: color,
                            tint: tint,
                            books: stores.shelf.on(status),
                            loading: stores.shelf.books == null,
                            open: _open.contains(status),
                            onToggle: () => setState(() => _open.contains(status) ? _open.remove(status) : _open.add(status)),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 28),
                Rise(index: 4, child: const Eyebrow('Manga', header: true)),
                const SizedBox(height: 10),
                if (manga.isEmpty)
                  Rise(
                    index: 4,
                    child: Panel(
                      child: Text(
                        'Manga and comics you open on this phone show here, at the page you reached.',
                        style: sans(13, color: Dn.text2, height: 1.45),
                      ),
                    ),
                  )
                else
                  for (final (i, r) in manga.indexed)
                    Padding(
                      padding: EdgeInsets.only(top: i == 0 ? 0 : 10),
                      child: Rise(
                        index: 4 + i,
                        child: _MangaRow(record: r),
                      ),
                    ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _DownloadCard extends StatelessWidget {
  const _DownloadCard({required this.detail});
  final BookDetail detail;

  Future<void> _play(BuildContext context) async {
    final scope = AppScope.of(context);
    try {
      await scope.player.open(detail, scope.session.api, downloadedOnly: true);
      if (!scope.player.isPlaying) await scope.player.toggle();
      if (context.mounted) openPlayer(context);
    } catch (error) {
      if (context.mounted) reportError(context, error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final downloads = scope.downloads;
    final book = detail.book;
    final progress = downloads.inProgress[book.id];
    final onPhone = detail.tracks.where((t) => downloads.has(book.id, t.index)).toList();
    final whole = onPhone.length == detail.tracks.length;
    final playingNow = scope.player.book?.id == book.id && scope.player.isPlaying;
    final seconds = onPhone.fold<double>(0, (sum, t) => sum + t.seconds);
    final sub = progress != null
        ? 'Downloading… ${(progress * 100).round()}%'
        : [
            whole ? 'Saved on this phone' : '${onPhone.length} of ${plural(detail.tracks.length, 'track')}',
            spokenLength(seconds),
            fileSize(downloads.bytes(book.id)),
          ].join(' · ');
    return Container(
      decoration: BoxDecoration(
        color: Dn.ink1,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: Dn.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(
            left: -40,
            top: -30,
            width: 170,
            height: 170,
            child: CoverColor(
              url: book.coverUrl,
              seed: book.id,
              builder: (context, c) => Glow(color: c, opacity: 0.45),
            ),
          ),
          Row(
            children: [
              Expanded(
                child: Press(
                  onTap: onPhone.isEmpty ? null : () => _play(context),
                  label: 'Play ${book.title} from this phone. $sub',
                  excludeChildSemantics: true,
                  radius: 20,
                  scale: 0.98,
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      children: [
                        BookCover.of(book, width: 56),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                book.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: display(18, color: Dn.text, height: 1.15),
                              ),
                              const SizedBox(height: 2),
                              Row(
                                children: [
                                  if (playingNow) ...[const EqBars(height: 11), const SizedBox(width: 6)],
                                  Flexible(
                                    child: Text(
                                      sub,
                                      maxLines: 2,
                                      style: sans(12, color: whole && progress == null ? Dn.ok : Dn.text2, height: 1.35, tabular: true),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 8),
                              GrowBar(progress ?? onPhone.length / detail.tracks.length, color: whole && progress == null ? Dn.ok : Dn.violet),
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        const BkIcon(BkIcons.headphones, size: 22, color: Dn.violet),
                      ],
                    ),
                  ),
                ),
              ),
              progress != null
                  ? RoundButton(BkIcons.x, label: 'Stop downloading ${book.title}', onTap: () => downloads.cancel(book.id))
                  : RoundButton(
                      BkIcons.trash,
                      label: 'Remove the download of ${book.title}',
                      onTap: () async {
                        await downloads.removeBook(book.id);
                        showToast('Removed ${book.title} from this phone');
                      },
                    ),
              const SizedBox(width: 4),
            ],
          ),
        ],
      ),
    );
  }
}

class _ShelfRow extends StatelessWidget {
  const _ShelfRow({
    required this.name,
    required this.icon,
    required this.color,
    required this.tint,
    required this.books,
    required this.loading,
    required this.open,
    required this.onToggle,
  });
  final String name;
  final BkIcons icon;
  final Color color;
  final Color tint;
  final List<ShelfBook> books;
  final bool loading;
  final bool open;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    final line = MediaQuery.textScalerOf(context).scale(11) * 1.25;
    return Container(
      decoration: const BoxDecoration(
        border: Border(bottom: BorderSide(color: Color(0x0FFFFFFF))),
      ),
      child: Column(
        children: [
          Semantics(
            expanded: open,
            child: Press(
              onTap: onToggle,
              label: '$name, ${loading ? 'loading' : plural(books.length, 'book')}',
              excludeChildSemantics: true,
              radius: 0,
              scale: 0.99,
              child: Container(
                constraints: const BoxConstraints(minHeight: 60),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                child: Row(
                  children: [
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(color: tint, borderRadius: BorderRadius.circular(12)),
                      alignment: Alignment.center,
                      child: BkIcon(icon, size: 19, color: color),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        name,
                        style: sans(15, weight: FontWeight.w700, color: Dn.text),
                      ),
                    ),
                    Container(
                      constraints: const BoxConstraints(minWidth: 28),
                      height: 24,
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: Dn.ink3, borderRadius: BorderRadius.circular(999)),
                      child: Text(
                        loading ? '·' : '${books.length}',
                        style: sans(12, weight: FontWeight.w800, color: Dn.text, tabular: true),
                      ),
                    ),
                    const SizedBox(width: 10),
                    AnimatedRotation(
                      turns: open ? 0.5 : 0,
                      duration: motion(context, 300),
                      child: const BkIcon(BkIcons.down, size: 18, color: Dn.text3),
                    ),
                  ],
                ),
              ),
            ),
          ),
          AnimatedSize(
            duration: motion(context, 340),
            curve: easeOut,
            alignment: Alignment.topCenter,
            child: !open
                ? const SizedBox(width: double.infinity)
                : books.isEmpty
                ? Padding(
                    padding: const EdgeInsets.fromLTRB(14, 0, 14, 16),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: Text(loading ? 'Loading…' : 'Empty shelf.', style: sans(13, color: Dn.text3)),
                    ),
                  )
                : SizedBox(
                    height: 108 + 6 + line * 2 + 26,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      padding: const EdgeInsets.fromLTRB(14, 4, 14, 16),
                      itemCount: books.length,
                      separatorBuilder: (_, _) => const SizedBox(width: 12),
                      itemBuilder: (context, i) {
                        final b = books[i].book;
                        final tag = 'lib-${b.id}';
                        return Rise(
                          index: i,
                          child: SizedBox(
                            width: 72,
                            child: Press(
                              onTap: () => openBook(context, b, heroTag: tag),
                              label: '${b.title}, ${b.authorLine}',
                              excludeChildSemantics: true,
                              radius: 6,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  BookCover.of(b, width: 72, heroTag: tag),
                                  const SizedBox(height: 6),
                                  Text(
                                    b.title,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: sans(11, weight: FontWeight.w700, color: Dn.text, height: 1.25),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _MangaRow extends StatelessWidget {
  const _MangaRow({required this.record});
  final MangaRecord record;

  @override
  Widget build(BuildContext context) {
    final book = record.book;
    return Press(
      onTap: () => openMangaRecord(context, record),
      label: 'Read ${book.title}, page ${record.page} of ${record.pages}',
      excludeChildSemantics: true,
      radius: 20,
      scale: 0.98,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Dn.ink1,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: Dn.line),
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned(
              left: -52,
              top: -40,
              width: 170,
              height: 170,
              child: CoverColor(
                url: book.coverUrl,
                seed: book.id,
                builder: (context, c) => Glow(color: c, opacity: 0.45),
              ),
            ),
            Row(
              children: [
                BookCover.of(book, width: 56),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        book.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: display(18, color: Dn.text, height: 1.15),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        [
                          if (book.authors.isNotEmpty) book.authorLine,
                          'Page ${record.page} of ${record.pages}',
                          record.rightToLeft ? 'right to left' : 'left to right',
                        ].join(' · '),
                        maxLines: 2,
                        style: sans(13, color: Dn.text2),
                      ),
                      const SizedBox(height: 8),
                      GrowBar(record.page / record.pages, rtl: record.rightToLeft),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                const BkIcon(BkIcons.forward, size: 20, color: Dn.text3),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
