import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api.dart';
import '../main.dart';
import '../widgets.dart';
import 'book_screen.dart';
import 'home_screen.dart' show BookRow;

/// An author: photo, a short biography, and their books, the most read or the highest rated first.
class AuthorScreen extends StatefulWidget {
  /// [nameOrKey] is the author's name as a book gives it, or an Open Library author key;
  /// [bookId] is the book it came from, so the server picks the right author of that name.
  const AuthorScreen({super.key, required this.nameOrKey, this.bookId});
  final String nameOrKey;
  final String? bookId;

  @override
  State<AuthorScreen> createState() => _AuthorScreenState();
}

class _AuthorScreenState extends State<AuthorScreen> {
  AuthorPage? _page;
  String? _loadError;
  String _sort = 'readers';
  bool _wholeBio = false;

  Api get _api => AppScope.of(context).session.api!;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_page == null && _loadError == null) _load();
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final page = await _api.author(_page?.key ?? widget.nameOrKey, bookId: widget.bookId, sort: _sort);
      if (mounted) setState(() => _page = page);
    } catch (error) {
      if (!mounted) return;
      if (error is ApiException && error.signedOut) {
        reportError(context, error);
        Navigator.of(context).pop();
      } else {
        setState(() => _loadError = '$error');
      }
    }
  }

  Future<void> _sortBy(String sort) async {
    if (sort == _sort) return;
    setState(() => _sort = sort);
    try {
      final page = await _api.author(_page?.key ?? widget.nameOrKey, bookId: widget.bookId, sort: sort);
      if (mounted) setState(() => _page = page);
    } catch (error) {
      if (mounted) reportError(context, error);
    }
  }

  Future<void> _openBook(String id) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookScreen(bookId: id)));
    // The book may have been put on a shelf.
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    return PageBars(
      child: Scaffold(
        body: SafeArea(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                child: Row(children: [RoundIconButton(BkIcons.back, tooltip: 'Back', onPressed: () => Navigator.of(context).maybePop())]),
              ),
              Expanded(
                child: page == null
                    ? (_loadError == null ? const Center(child: CircularProgressIndicator()) : Problem(message: _loadError!, onRetry: _load))
                    : RefreshIndicator(onRefresh: _load, child: _content(page)),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _content(AuthorPage page) {
    final c = Bk.of(context);
    final bio = page.bio?.trim();
    final longBio = bio != null && bio.length > 280;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 40),
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _Photo(page),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Caps('Author'),
                  const SizedBox(height: 6),
                  Semantics(
                    header: true,
                    child: Text(page.name, style: serif(26, weight: FontWeight.w500, color: c.text, height: 1.15)),
                  ),
                  if (page.years != null) ...[const SizedBox(height: 6), Text(page.years!, style: sans(16, color: c.text))],
                  const SizedBox(height: 6),
                  Text(
                    [plural(page.works.length, 'book'), if (page.onShelves > 0) '${page.onShelves} on your shelves'].join(' · '),
                    style: sans(13, color: c.muted, height: 1.4),
                  ),
                ],
              ),
            ),
          ],
        ),
        if (bio != null && bio.isNotEmpty) ...[
          const SizedBox(height: 24),
          Text(
            bio,
            maxLines: longBio && !_wholeBio ? 6 : null,
            overflow: longBio && !_wholeBio ? TextOverflow.ellipsis : null,
            style: serif(16, color: c.prose, height: 1.6),
          ),
          if (longBio)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                style: TextButton.styleFrom(minimumSize: const Size(44, 44), padding: EdgeInsets.zero, foregroundColor: c.accent, textStyle: sans(14, weight: FontWeight.w600)),
                onPressed: () => setState(() => _wholeBio = !_wholeBio),
                child: Text(_wholeBio ? 'Show less' : 'Read more'),
              ),
            ),
          if (page.bioSourceUrl != null)
            InkWell(
              onTap: () => launchUrl(Uri.parse(page.bioSourceUrl!), mode: LaunchMode.externalApplication),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(
                  'From ${page.bioSourceName ?? 'the web'}${page.bioSourceName == 'Wikipedia' ? ', under the CC BY-SA licence' : ''}. Tap to open it.',
                  style: sans(13, color: c.muted, height: 1.4),
                ),
              ),
            ),
        ],
        Container(
          margin: const EdgeInsets.only(top: 28),
          padding: const EdgeInsets.only(top: 24),
          decoration: BoxDecoration(border: Border(top: BorderSide(color: c.border))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                header: true,
                child: Text('Books', style: serif(22, weight: FontWeight.w500, color: c.text, height: 1.25)),
              ),
              const SizedBox(height: 6),
              Text(
                _sort == 'rating'
                    ? 'Highest rated on Open Library first; books with only a few ratings come last.'
                    : 'The ones most Open Library readers have shelved first. English editions only.',
                style: sans(13, color: c.muted, height: 1.45),
              ),
              const SizedBox(height: 14),
              Segmented<String>(
                choices: const [('readers', 'Most read'), ('rating', 'Highest rated')],
                selected: _sort,
                onSelected: _sortBy,
              ),
              const SizedBox(height: 6),
              if (page.works.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  child: Text('Open Library lists no books with English editions for this author.', style: sans(14, color: c.muted, height: 1.45)),
                )
              else
                for (final (i, work) in page.works.indexed)
                  BookRow(
                    book: work.book,
                    first: i == 0,
                    shelfStatus: work.status,
                    onTap: () => _openBook(work.book.id),
                  ),
            ],
          ),
        ),
      ],
    );
  }
}

/// The author's photo, or their initials on a cloth-coloured block when there is none.
class _Photo extends StatelessWidget {
  const _Photo(this.page);
  final AuthorPage page;

  @override
  Widget build(BuildContext context) {
    final initials = page.name.split(RegExp(r'\s+')).where((p) => p.isNotEmpty).map((p) => p[0].toUpperCase()).toList();
    final placeholder = Container(
      color: const Color(0xFF3D5246),
      alignment: Alignment.center,
      child: Text(
        initials.isEmpty ? '?' : (initials.length == 1 ? initials.first : '${initials.first}${initials.last}'),
        style: serif(34, weight: FontWeight.w500, color: const Color(0xFFF1E6D0)),
      ),
    );
    return Semantics(
      image: true,
      label: 'Photo of ${page.name}',
      child: Container(
        width: 112,
        height: 140,
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(5)),
        clipBehavior: Clip.antiAlias,
        child: page.photoUrl == null
            ? placeholder
            : Image.network(
                page.photoUrl!,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => placeholder,
                frameBuilder: (_, child, frame, sync) => sync || frame != null ? child : placeholder,
              ),
      ),
    );
  }
}
