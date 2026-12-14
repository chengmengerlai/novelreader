import Dexie, { type Table } from 'dexie'
import type { BookFileRecord, BookMeta, Bookmark } from '../types'

class ShiyeDatabase extends Dexie {
  books!: Table<BookMeta, string>
  files!: Table<BookFileRecord, string>
  bookmarks!: Table<Bookmark, string>

  constructor() {
    super('shiye-reader')
    this.version(1).stores({
      books: 'id, addedAt, lastReadAt, format',
      files: 'id',
      bookmarks: 'id, bookId, createdAt',
    })
  }
}

export const db = new ShiyeDatabase()

export async function deleteBook(id: string) {
  await db.transaction('rw', db.books, db.files, db.bookmarks, async () => {
    await db.books.delete(id)
    await db.files.delete(id)
    await db.bookmarks.where('bookId').equals(id).delete()
  })
}

export async function addReadingSeconds(id: string, seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return
  await db.books.where('id').equals(id).modify((book) => {
    book.readSeconds = (book.readSeconds || 0) + seconds
  })
}
