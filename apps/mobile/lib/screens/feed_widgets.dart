import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api.dart';
import '../palette.dart';
import '../stores.dart';
import '../widgets.dart';
import 'book_screen.dart';

/// One row of the laid-out feed.
sealed class FeedRow {}

class PairRow extends FeedRow {
  PairRow(this.cards);
  final List<FeedBook> cards;
}

class HeroRow extends FeedRow {
  HeroRow(this.card);
  final FeedBook card;
}

class StripRow extends FeedRow {
  StripRow(this.bookId, this.strip);
  final String bookId;
  final FeedStrip strip;
}

class DividerRow extends FeedRow {
  DividerRow(this.divider);
  final FeedDivider divider;
}

/// Lays the feed out as the design does: pairs of tall cards, a full-width pick every ninth card,
/// and a "Because you liked" strip after the row of each liked card.
List<FeedRow> layoutFeed(FeedStore feed) {
  final rows = <FeedRow>[];
  FeedBook? pending;
  final queued = <FeedRow>[];
  StripRow? stripOf(FeedBook e) {
    final strip = feed.strips[e.item.book.id];
    return strip != null && e.item.vote == 'up' ? StripRow(e.item.book.id, strip) : null;
  }

  void flush() {
    rows.addAll(queued);
    queued.clear();
  }

  for (final e in feed.entries) {
    if (e is FeedDivider) {
      if (pending != null) rows.add(PairRow([pending]));
      pending = null;
      flush();
      rows.add(DividerRow(e));
      continue;
    }
    final book = e as FeedBook;
    final strip = stripOf(book);
    if (book.hero) {
      rows.add(HeroRow(book));
      if (strip != null) rows.add(strip);
      continue;
    }
    if (pending != null) {
      rows.add(PairRow([pending, book]));
      pending = null;
      if (strip != null) queued.add(strip);
      flush();
      continue;
    }
    pending = book;
    if (strip != null) queued.add(strip);
  }
  if (pending != null) rows.add(PairRow([pending]));
  flush();
  return rows;
}

Future<void> openFeedBook(BuildContext context, Book book, Object heroTag) async {
  final stores = Stores.of(context);
  await Navigator.of(context).push(pageRoute(context, BookScreen(bookId: book.id, initial: book, heroTag: heroTag)));
  await stores.shelf.load();
}

/// The card leaving after a thumbs down: it shrinks and fades in 300 ms.
class _Leaving extends StatelessWidget {
  const _Leaving({required this.leaving, required this.child});
  final bool leaving;
  final Widget child;

  @override
  Widget build(BuildContext context) => AnimatedOpacity(
    opacity: leaving ? 0 : 1,
    duration: motion(context, 300),
    curve: Curves.easeIn,
    child: AnimatedScale(
      scale: leaving ? 0.82 : 1,
      duration: motion(context, 300),
      curve: Curves.easeIn,
      child: AnimatedSlide(offset: leaving ? const Offset(0, 0.03) : Offset.zero, duration: motion(context, 300), child: child),
    ),
  );
}

/// Thumbs up: fills gold with a pop and a ring bursting out of it when pressed.
class ThumbUp extends StatefulWidget {
  const ThumbUp({super.key, required this.title, required this.on, required this.pops, required this.onTap, this.width});
  final String title;
  final bool on;
  final int pops;
  final VoidCallback onTap;
  final double? width;

  @override
  State<ThumbUp> createState() => _ThumbUpState();
}

class _ThumbUpState extends State<ThumbUp> with SingleTickerProviderStateMixin {
  late final AnimationController _pop = AnimationController(vsync: this, duration: const Duration(milliseconds: 600));

  @override
  void didUpdateWidget(ThumbUp old) {
    super.didUpdateWidget(old);
    if (widget.pops > old.pops && widget.on && !calm(context)) _pop.forward(from: 0);
  }

  @override
  void dispose() {
    _pop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final on = widget.on;
    return Semantics(
      toggled: on,
      child: Press(
        onTap: () {
          HapticFeedback.lightImpact();
          widget.onTap();
        },
        label: 'Like ${widget.title}',
        tooltip: 'More like this',
        excludeChildSemantics: true,
        radius: 14,
        child: AnimatedContainer(
          duration: motion(context, 250),
          width: widget.width,
          height: 48,
          decoration: BoxDecoration(
            color: on ? Dn.goldSoft : Dn.ink2,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: on ? const Color(0x73F5B544) : const Color(0x0FFFFFFF)),
          ),
          child: AnimatedBuilder(
            animation: _pop,
            builder: (context, _) {
              final t = _pop.value;
              // 35%: big and tilted; 70%: a touch small; then settled.
              final scale = t == 0 || t == 1
                  ? 1.0
                  : t < 0.35
                  ? 1 + 0.45 * (t / 0.35)
                  : t < 0.7
                  ? 1.45 - 0.55 * ((t - 0.35) / 0.35)
                  : 0.9 + 0.1 * ((t - 0.7) / 0.3);
              final tilt = t == 0 || t == 1 ? 0.0 : (t < 0.35 ? -14 * (t / 0.35) : -14 * (1 - (t - 0.35) / 0.65)) * math.pi / 180;
              return Stack(
                alignment: Alignment.center,
                clipBehavior: Clip.none,
                children: [
                  if (t > 0 && t < 1)
                    Positioned.fill(
                      child: IgnorePointer(
                        child: Transform.scale(
                          scale: 0.6 + 0.7 * easeOut.transform(t),
                          child: Container(
                            margin: const EdgeInsets.all(3),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: Dn.gold.withValues(alpha: 0.9 * (1 - t)), width: 2),
                            ),
                          ),
                        ),
                      ),
                    ),
                  Transform.rotate(
                    angle: tilt,
                    child: Transform.scale(
                      scale: scale,
                      child: BkIcon(BkIcons.thumbUp, size: 21, color: on ? Dn.gold : Dn.text2, fill: on ? Dn.gold : null),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class ThumbDown extends StatelessWidget {
  const ThumbDown({super.key, required this.title, required this.onTap, this.width});
  final String title;
  final VoidCallback onTap;
  final double? width;

  @override
  Widget build(BuildContext context) => Semantics(
    toggled: false,
    child: Press(
      onTap: () {
        HapticFeedback.lightImpact();
        onTap();
      },
      label: 'Not for me: $title',
      tooltip: 'Not for me',
      excludeChildSemantics: true,
      radius: 14,
      child: Container(
        width: width,
        height: 48,
        decoration: BoxDecoration(
          color: Dn.ink2,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0x0FFFFFFF)),
        ),
        alignment: Alignment.center,
        child: const BkIcon(BkIcons.thumbDown, size: 21, color: Dn.text2),
      ),
    ),
  );
}

/// A tall card in a pair: cover, title, author, the highest rating and its source, why it is here,
/// and the thumbs.
class FeedCard extends StatelessWidget {
  const FeedCard({super.key, required this.entry, required this.feed});
  final FeedBook entry;
  final FeedStore feed;

  @override
  Widget build(BuildContext context) {
    final item = entry.item;
    final book = item.book;
    final tag = 'feed-${entry.serial}-${book.id}';
    return _Leaving(
      leaving: entry.leaving,
      child: Rise(
        once: tag,
        index: entry.serial % 8,
        scale: 0.94,
        child: Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: Dn.ink1,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: Dn.line),
          ),
          clipBehavior: Clip.antiAlias,
          child: Stack(
            children: [
              Positioned(
                left: 0,
                right: 0,
                top: 0,
                child: FractionallySizedBox(
                  widthFactor: 1.05,
                  child: AspectRatio(
                    aspectRatio: 0.72,
                    child: CoverColor(
                      url: book.coverUrl,
                      seed: book.id,
                      builder: (context, color) => Glow(color: color),
                    ),
                  ),
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Press(
                    onTap: () => openFeedBook(context, book, tag),
                    label: 'Open ${book.title} by ${book.authorLine}',
                    excludeChildSemantics: true,
                    radius: 10,
                    scale: 0.97,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        BookCover.of(book, width: double.infinity, radius: 10, heroTag: tag),
                        const SizedBox(height: 10),
                        Text(
                          book.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: display(15, color: Dn.text, height: 1.22, tracking: -0.01),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          book.authorLine,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: sans(12, color: Dn.text2),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 6),
                  RatingLine(item.rating ?? book.best, showCount: false),
                  if (item.reason.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 5),
                      child: Text(
                        item.reason,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: sans(12, weight: FontWeight.w600, color: Dn.violet, height: 1.35),
                      ),
                    ),
                  const Spacer(),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: ThumbUp(title: book.title, on: item.vote == 'up', pops: entry.pops, onTap: () => feed.like(entry)),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: ThumbDown(title: book.title, onTap: () => feed.dislike(entry)),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The full-width pick: a bigger cover, the genres, and the thumbs beside the reason.
class FeedHeroCard extends StatelessWidget {
  const FeedHeroCard({super.key, required this.entry, required this.feed});
  final FeedBook entry;
  final FeedStore feed;

  @override
  Widget build(BuildContext context) {
    final item = entry.item;
    final book = item.book;
    final rating = item.rating ?? book.best;
    final tag = 'feed-${entry.serial}-${book.id}';
    return _Leaving(
      leaving: entry.leaving,
      child: Rise(
        once: tag,
        index: entry.serial % 8,
        scale: 0.94,
        child: Container(
          padding: const EdgeInsets.all(14),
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
                left: -80,
                top: -70,
                width: 290,
                height: 330,
                child: CoverColor(
                  url: book.coverUrl,
                  seed: book.id,
                  builder: (context, color) => Glow(color: color, opacity: 0.6, breathe: true),
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Press(
                    onTap: () => openFeedBook(context, book, tag),
                    label: 'Open ${book.title} by ${book.authorLine}',
                    excludeChildSemantics: true,
                    radius: 12,
                    scale: 0.98,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        BookCover.of(book, width: 120, heroTag: tag),
                        const SizedBox(width: 14),
                        Expanded(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(minHeight: 180),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Eyebrow(entry.eyebrow ?? 'Top pick for you', color: Dn.gold),
                                const SizedBox(height: 6),
                                Text(
                                  book.title,
                                  maxLines: 3,
                                  overflow: TextOverflow.ellipsis,
                                  style: display(21, color: Dn.text, height: 1.12),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  book.authorLine,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: sans(13, color: Dn.text2),
                                ),
                                const SizedBox(height: 8),
                                RatingLine(rating, size: 13),
                                const SizedBox(height: 8),
                                Wrap(spacing: 4, runSpacing: 4, children: [for (final g in book.categories.take(2)) Tag(g)]),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          item.reason,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: sans(13, weight: FontWeight.w600, color: Dn.violet, height: 1.35),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ThumbUp(title: book.title, on: item.vote == 'up', pops: entry.pops, onTap: () => feed.like(entry), width: 56),
                      const SizedBox(width: 8),
                      ThumbDown(title: book.title, onTap: () => feed.dislike(entry), width: 56),
                    ],
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// "Because you liked …": three picks in a violet band, right under the liked card.
class FeedStripCard extends StatelessWidget {
  const FeedStripCard({super.key, required this.row});
  final StripRow row;

  @override
  Widget build(BuildContext context) {
    final items = row.strip.items;
    final scaler = MediaQuery.textScalerOf(context);
    final line = scaler.scale(13) * 1.3;
    final rating = scaler.scale(12) * 1.45;
    return Rise(
      child: Container(
        padding: const EdgeInsets.only(top: 12),
        decoration: BoxDecoration(
          color: const Color(0x14A99BFF),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: const Color(0x3DA99BFF)),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Row(
                children: [
                  const BkIcon(BkIcons.thumbUp, size: 16, color: Dn.violet, fill: Dn.violet),
                  const SizedBox(width: 8),
                  Expanded(child: Eyebrow(row.strip.title, color: Dn.violet, header: true)),
                ],
              ),
            ),
            SizedBox(
              // Padding, cover, title (two lines), rating line, and a little room.
              height: 12 + 192 + 8 + line * 2 + 3 + rating + 14 + 6,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
                itemCount: items == null ? 3 : items.length,
                separatorBuilder: (_, _) => const SizedBox(width: 12),
                itemBuilder: (context, i) {
                  if (items == null) {
                    return const SizedBox(
                      width: 128,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Skeleton(width: 128, height: 192, radius: 10),
                          SizedBox(height: 10),
                          Skeleton(width: 100, height: 12),
                          SizedBox(height: 6),
                          Skeleton(width: 70, height: 10),
                        ],
                      ),
                    );
                  }
                  final item = items[i];
                  final book = item.book;
                  final tag = 'strip-${row.bookId}-${book.id}';
                  return Rise(
                    index: i,
                    child: SizedBox(
                      width: 128,
                      child: Press(
                        onTap: () => openFeedBook(context, book, tag),
                        label: 'Open ${book.title} by ${book.authorLine}',
                        excludeChildSemantics: true,
                        radius: 10,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Stack(
                              clipBehavior: Clip.none,
                              children: [
                                Positioned(
                                  left: -12,
                                  top: 6,
                                  width: 152,
                                  height: 204,
                                  child: CoverColor(
                                    url: book.coverUrl,
                                    seed: book.id,
                                    builder: (context, c) => Glow(color: c, opacity: 0.5),
                                  ),
                                ),
                                BookCover.of(book, width: 128, heroTag: tag),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(
                              book.title,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: sans(13, weight: FontWeight.w700, color: Dn.text, height: 1.3),
                            ),
                            const SizedBox(height: 3),
                            RatingLine(item.rating ?? book.best, size: 11, showCount: false, color: Dn.text3),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A gold rule with a star and a title across it: "Beyond Fantasy", "Worth a second look".
class FeedDividerView extends StatelessWidget {
  const FeedDividerView({super.key, required this.divider});
  final FeedDivider divider;

  @override
  Widget build(BuildContext context) => Rise(
    child: Padding(
      padding: const EdgeInsets.only(top: 18, bottom: 4),
      child: Column(
        children: [
          Row(
            children: [
              const Expanded(child: Divider(color: Color(0x59F5B544))),
              const SizedBox(width: 12),
              const BkIcon(BkIcons.sparkle, size: 16, color: Dn.gold),
              const SizedBox(width: 6),
              Flexible(
                child: Semantics(
                  header: true,
                  child: Text(
                    divider.label,
                    textAlign: TextAlign.center,
                    style: display(20, color: Dn.text),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              const Expanded(child: Divider(color: Color(0x59F5B544))),
            ],
          ),
          if (divider.sub.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              divider.sub,
              textAlign: TextAlign.center,
              style: sans(12, color: Dn.text3, height: 1.4),
            ),
          ],
        ],
      ),
    ),
  );
}

/// Four shimmering cards while the next books load.
class FeedSkeletons extends StatelessWidget {
  const FeedSkeletons({super.key});

  @override
  Widget build(BuildContext context) {
    Widget card(double w1, double w2) => Container(
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: Dn.ink1,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: Dn.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const AspectRatio(
            aspectRatio: 2 / 3,
            child: Skeleton(radius: 10, height: double.infinity, widthFactor: 1),
          ),
          const SizedBox(height: 12),
          Skeleton(height: 14, widthFactor: w1),
          const SizedBox(height: 8),
          Skeleton(height: 11, widthFactor: w2),
          const SizedBox(height: 8),
          const Skeleton(height: 11, widthFactor: 0.58),
          const SizedBox(height: 12),
          const Row(
            children: [
              Expanded(child: Skeleton(height: 48, radius: 14, widthFactor: 1)),
              SizedBox(width: 6),
              Expanded(child: Skeleton(height: 48, radius: 14, widthFactor: 1)),
            ],
          ),
        ],
      ),
    );
    return Semantics(
      label: 'Loading more books',
      child: Column(
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: card(0.86, 0.6)),
              const SizedBox(width: 12),
              Expanded(child: card(0.7, 0.5)),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: card(0.78, 0.44)),
              const SizedBox(width: 12),
              Expanded(child: card(0.9, 0.62)),
            ],
          ),
        ],
      ),
    );
  }
}

/// A row of the feed as a widget.
class FeedRowView extends StatelessWidget {
  const FeedRowView({super.key, required this.row, required this.feed});
  final FeedRow row;
  final FeedStore feed;

  @override
  Widget build(BuildContext context) {
    final r = row;
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: switch (r) {
        PairRow(:final cards) => IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Expanded(
                child: FeedCard(key: ValueKey('c-${cards[0].serial}'), entry: cards[0], feed: feed),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: cards.length > 1 ? FeedCard(key: ValueKey('c-${cards[1].serial}'), entry: cards[1], feed: feed) : const SizedBox.shrink(),
              ),
            ],
          ),
        ),
        HeroRow(:final card) => FeedHeroCard(key: ValueKey('h-${card.serial}'), entry: card, feed: feed),
        StripRow() => FeedStripCard(row: r),
        DividerRow(:final divider) => FeedDividerView(divider: divider),
      },
    );
  }
}
