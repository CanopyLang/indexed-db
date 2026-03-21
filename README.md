# canopy/indexed-db

Type-safe IndexedDB wrapper with schema versioning, JSON Codec integration, and explicit transaction control.

## Installation

```
canopy install canopy/indexed-db
```

## Core Concept

IndexedDB is a transactional, key-value object store built into the browser. This package wraps it with a typed API that enforces schema migrations through versioned `Migration` values, encodes and decodes records via JSON Codecs, and surfaces every failure as a typed `Error` rather than an exception.

Databases are opened once and reused. All reads and writes happen inside a `Transaction`, which auto-commits when all operations within it complete.

## Quick Start

```canopy
import IndexedDb
import IndexedDb.Migration as Migration
import IndexedDb.Store as Store
import IndexedDb.Error exposing (Error)
import Json.Codec as Codec


type alias Note =
    { id : String
    , body : String
    }


noteCodec : Codec.Codec Note
noteCodec =
    Codec.object Note
        |> Codec.field "id" .id Codec.string
        |> Codec.field "body" .body Codec.string
        |> Codec.buildObject


migration : Migration.Migration
migration =
    Migration.create
        |> Migration.addStore "notes" { keyPath = "id", autoIncrement = False }


-- Open the database (version 1, runs migration once)
openDb : Task Error IndexedDb.Database
openDb =
    IndexedDb.open "notes-app" 1 migration


-- Write a note
saveNote : IndexedDb.Database -> Note -> Task Error ()
saveNote db note =
    IndexedDb.transaction db [ "notes" ] IndexedDb.ReadWrite
        |> Task.andThen (Store.put noteCodec note)


-- Read a note by key
fetchNote : IndexedDb.Database -> String -> Task Error (Maybe Note)
fetchNote db noteId =
    IndexedDb.transaction db [ "notes" ] IndexedDb.ReadOnly
        |> Task.andThen (Store.get noteCodec noteId)
```

## API Summary

### IndexedDb

| Function | Signature | Description |
|---|---|---|
| `open` | `String -> Int -> Migration -> Task Error Database` | Open (or upgrade) a named database at the given version |
| `close` | `Database -> Cmd msg` | Close the database connection |
| `transaction` | `Database -> List StoreName -> TransactionMode -> Task Error Transaction` | Begin a transaction scoped to the named stores |

### IndexedDb.Store

| Function | Signature | Description |
|---|---|---|
| `put` | `Codec a -> a -> Transaction -> Task Error ()` | Insert or replace a record |
| `get` | `Codec a -> KeyPath -> Transaction -> Task Error (Maybe a)` | Retrieve a record by key, or `Nothing` if absent |
| `delete` | `KeyPath -> Transaction -> Task Error ()` | Remove a record by key |
| `getAll` | `Codec a -> Transaction -> Task Error (List a)` | Retrieve all records in the store |

### IndexedDb.Index

Query records by a secondary index rather than by primary key.

### IndexedDb.Cursor

Iterate over records in key order, with optional range filtering.

### IndexedDb.Range

Construct key ranges (`only`, `lowerBound`, `upperBound`, `bound`) for use with cursors and index queries.

### IndexedDb.Migration

Build schema migrations declaratively. `addStore`, `removeStore`, `addIndex`, and `removeIndex` are composed with `|>` and applied only when the version number advances.

### IndexedDb.Error

The `Error` type enumerates every failure mode: `VersionError`, `TransactionAborted`, `ConstraintError`, `DataError`, `DecodeError`, `NotFoundError`, and `UnknownError String`.

## Gotchas

**Transactions auto-commit.** A transaction commits as soon as all operations issued against it complete. Do not store a `Transaction` value and pass it across an async boundary (for example, across a `Task.andThen` that performs an HTTP request). The transaction will have already committed by the time the continuation runs.

**Migration runs only on version increment.** Passing the same version number as the stored database version skips the migration entirely. To add a new store or index, increment the version and extend the `Migration` value.

**Close before deletion.** Always call `IndexedDb.close` before deleting a database from external tooling or tests. An open connection blocks deletion and will cause a version-change transaction to hang.

## License

BSD-3-Clause
