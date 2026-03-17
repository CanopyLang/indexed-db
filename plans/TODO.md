# canopy/indexed-db — TODO

## Status: Production Ready (v1.0.0)

Type-safe IndexedDB client. CRUD, indexes, cursors, key ranges, migrations, error handling.

---

## Features to Add

- [ ] Codec integration — use canopy/codec for automatic serialization
- [ ] Transaction retry on abort
- [ ] Database versioning with automatic migration runner
- [ ] Bulk operations — putAll, deleteAll for batch efficiency
- [ ] Query builder — fluent API for complex queries
- [ ] Observable stores — subscribe to store changes
- [ ] Storage quota management
- [ ] `IndexedDb.Sync` — Sync local IndexedDB with remote API

---

## Test Improvements

- [ ] Adequate coverage (1 file, 666 lines) but limited by FFI dependency
- [ ] Add browser integration tests for actual database operations
- [ ] Add migration sequence tests
