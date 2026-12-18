export type Rating = { average: number; count: number };

export type RatingSource = "google" | "openlibrary";

export type Book = {
  /** `g_<Google volume id>` or `ol_<Open Library work id>` */
  id: string;
  title: string;
  subtitle?: string;
  authors: string[];
  description?: string;
  coverUrl?: string;
  published?: string;
  pageCount?: number;
  categories: string[];
  isbn13?: string;
  googleId?: string;
  openLibraryKey?: string;
  ratings: Partial<Record<RatingSource, Rating>>;
  /**
   * From Open Library search, not stored with the book: "public" for a public-domain book that
   * Internet Archive offers freely, "borrowable" / "printdisabled" for lend-only ones.
   */
  ebookAccess?: string;
  /** Internet Archive items of the book, from the same search. */
  iaIds?: string[];
};

export type ShelfStatus = "want" | "reading" | "read" | "library";

export type ShelfEntry = {
  bookId: string;
  status: ShelfStatus;
  /** In the Google Play Books library. */
  owned: boolean;
  myRating?: number;
  notes?: string;
  /** 0 to 1 */
  progress: number;
  progressAt?: string;
  playPosition?: string;
  playPositionAt?: string;
  addedAt: string;
};

export type ShelfBook = Book & { shelf: ShelfEntry };

export type Digest = {
  summary: string;
  praise: string[];
  complaints: string[];
  bestFor: string;
  sources: { title: string; url: string }[];
  model: string;
  createdAt: string;
};
