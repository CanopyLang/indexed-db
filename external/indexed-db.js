// Canopy IndexedDB FFI -- IndexedDB lifecycle and operations
//
// Imported in IndexedDb.can, IndexedDb/Store.can, IndexedDb/Index.can, IndexedDb/Cursor.can via:
//   foreign import javascript "external/indexed-db.js" as IndexedDbFFI


// ERROR HELPER

/**
 * Convert a DOMException into a Canopy Error value.
 *
 * @canopy-type a -> b
 * @name _mapError
 */
function _mapError(err) {
    return _mapErrorImpl(err);
}

/**
 * Internal implementation of _mapError.
 * Separated so the compiler does not infer a concrete return type
 * from the object literals within.
 */
function _mapErrorImpl(err) {
    var name = (err && err.name) || 'UnknownError';
    var message = (err && err.message) || '';

    if (name === 'NotFoundError') {
        return { $: __canopy_debug ? 'NotFoundError' : 0, a: message };
    }
    if (name === 'ConstraintError') {
        return { $: __canopy_debug ? 'ConstraintError' : 1, a: message };
    }
    if (name === 'ReadOnlyError') {
        return { $: __canopy_debug ? 'ReadOnlyError' : 2 };
    }
    if (name === 'TransactionInactiveError') {
        return { $: __canopy_debug ? 'TransactionInactiveError' : 3 };
    }
    if (name === 'DataError') {
        return { $: __canopy_debug ? 'DataError' : 4, a: message };
    }
    if (name === 'AbortError') {
        return { $: __canopy_debug ? 'AbortError' : 5, a: message };
    }
    if (name === 'QuotaExceededError') {
        return { $: __canopy_debug ? 'QuotaExceededError' : 6 };
    }
    if (name === 'VersionError') {
        return { $: __canopy_debug ? 'VersionError' : 7, a: 0, b: 0 };
    }
    if (name === 'BlockedError') {
        return { $: __canopy_debug ? 'BlockedError' : 8 };
    }
    if (name === 'InvalidStateError') {
        return { $: __canopy_debug ? 'InvalidStateError' : 11, a: message };
    }
    return { $: __canopy_debug ? 'UnknownError' : 9, a: name + ': ' + message };
}

function _codecError(message) {
    return { $: __canopy_debug ? 'CodecError' : 10, a: message };
}


// RANGE HELPER

/**
 * Convert a JSON-encoded range (or null) to an IDBKeyRange.
 * The range is a plain JS object with a "type" field.
 *
 * @param {object|null} rangeJson - A JSON-encoded range or null
 * @returns {IDBKeyRange|undefined}
 */
function _toKeyRange(rangeJson) {
    if (rangeJson === null || rangeJson === undefined) {
        return undefined;
    }
    switch (rangeJson.type) {
        case 'only':
            return IDBKeyRange.only(rangeJson.value);
        case 'lowerBound':
            return IDBKeyRange.lowerBound(rangeJson.value, rangeJson.open);
        case 'upperBound':
            return IDBKeyRange.upperBound(rangeJson.value, rangeJson.open);
        case 'bound':
            return IDBKeyRange.bound(rangeJson.lower, rangeJson.upper, rangeJson.lowerOpen, rangeJson.upperOpen);
        default:
            return undefined;
    }
}


// LIST HELPERS

/**
 * Convert a Canopy List to a JavaScript array.
 */
function _listToArray(list) {
    var arr = [];
    while (list.b) {
        arr.push(list.a);
        list = list.b;
    }
    return arr;
}

/**
 * Convert a JavaScript array to a Canopy List.
 */
function _arrayToList(arr) {
    var list = _List_Nil;
    for (var i = arr.length - 1; i >= 0; i--) {
        list = _List_Cons(arr[i], list);
    }
    return list;
}


// MIGRATION HELPER

/**
 * Execute migration steps during onupgradeneeded.
 * Schema is now a JSON-encoded value (array of {version, steps}).
 *
 * @param {IDBDatabase} db - The database being upgraded
 * @param {IDBTransaction} transaction - The versionchange transaction
 * @param {Array} schema - JSON-decoded schema array
 * @param {number} oldVersion - The previous database version
 * @param {number} newVersion - The target database version
 */
function _runMigrations(db, transaction, schema, oldVersion, newVersion) {
    // Schema is a JSON array (already decoded from Canopy Encode.Value)
    var versions = schema.slice().sort(function(a, b) { return a.version - b.version; });

    for (var i = 0; i < versions.length; i++) {
        var v = versions[i];
        if (v.version > oldVersion && v.version <= newVersion) {
            var steps = v.steps;
            for (var j = 0; j < steps.length; j++) {
                _executeMigrationStep(db, transaction, steps[j]);
            }
        }
    }
}

/**
 * Execute a single JSON-encoded migration step.
 */
function _executeMigrationStep(db, transaction, step) {
    switch (step.type) {
        case 'createStore':
            var options = {};
            if (step.keyPath !== null) {
                options.keyPath = step.keyPath;
            }
            options.autoIncrement = step.autoIncrement;
            db.createObjectStore(step.name, options);
            break;

        case 'deleteStore':
            db.deleteObjectStore(step.name);
            break;

        case 'createIndex':
            var store = transaction.objectStore(step.storeName);
            store.createIndex(step.indexName, step.keyPath, {
                unique: step.unique,
                multiEntry: step.multiEntry
            });
            break;

        case 'deleteIndex':
            var store2 = transaction.objectStore(step.storeName);
            store2.deleteIndex(step.indexName);
            break;
    }
}


// DATABASE LIFECYCLE

/**
 * Open (or create) an IndexedDB database with schema migrations.
 * Schema is passed as a JSON-encoded value.
 *
 * @canopy-type String -> Int -> a -> Task b c
 * @name openDatabase
 */
var openDatabase = F3(function(name, version, schemaJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var request = indexedDB.open(name, version);

            request.onupgradeneeded = function(event) {
                var db = request.result;
                var txn = request.transaction;
                _runMigrations(db, txn, schemaJson, event.oldVersion, version);
            };

            request.onsuccess = function() {
                callback(_Scheduler_succeed(request.result));
            };

            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };

            request.onblocked = function() {
                callback(_Scheduler_fail({ $: __canopy_debug ? 'BlockedError' : 8 }));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});


/**
 * Close a database connection.
 *
 * @canopy-type a -> Task b ()
 * @name closeDatabase
 */
function closeDatabase(db) {
    return _Scheduler_binding(function(callback) {
        try {
            db.close();
            callback(_Scheduler_succeed(_Utils_Tuple0));
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
}


/**
 * Delete an entire database by name.
 *
 * @canopy-type String -> Task a ()
 * @name deleteDatabase
 */
function deleteDatabase(name) {
    return _Scheduler_binding(function(callback) {
        try {
            var request = indexedDB.deleteDatabase(name);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
}


// TRANSACTIONS

/**
 * Create a transaction and attach an onabort handler so that auto-aborted
 * transactions (e.g. due to an unhandled error or quota exceeded) surface as
 * a Canopy Task failure rather than silently completing.
 *
 * @param {IDBDatabase} db
 * @param {string[]} storeNames
 * @param {string} mode
 * @param {function} callback - The scheduler callback for the enclosing Task
 * @returns {IDBTransaction}
 */
function _createTxn(db, storeNames, mode, callback) {
    var txn = db.transaction(storeNames, mode);
    txn.onabort = function() {
        var err = txn.error || new DOMException('Transaction aborted', 'AbortError');
        callback(_Scheduler_fail(_mapError(err)));
    };
    return txn;
}


/**
 * Create a transaction.
 *
 * @canopy-type a -> b -> String -> Task c d
 * @name createTransaction
 */
var createTransaction = F3(function(db, storeNames, mode) {
    return _Scheduler_binding(function(callback) {
        try {
            var names = _listToArray(storeNames);
            var txn = _createTxn(db, names, mode, callback);
            callback(_Scheduler_succeed(txn));
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});


// STORE OPERATIONS

/**
 * @canopy-type a -> String -> b -> Task c ()
 * @name storePut
 */
var storePut = F3(function(db, storeName, value) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readwrite', callback);
            var store = txn.objectStore(storeName);
            var request = store.put(value);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> Task d ()
 * @name storePutWithKey
 */
var storePutWithKey = F4(function(db, storeName, key, value) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readwrite', callback);
            var store = txn.objectStore(storeName);
            var request = store.put(value, key);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> Task c ()
 * @name storePutIn
 */
var storePutIn = F3(function(txn, storeName, value) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var request = store.put(value);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> Task d ()
 * @name storePutWithKeyIn
 */
var storePutWithKeyIn = F4(function(txn, storeName, key, value) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var request = store.put(value, key);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> Task d (Maybe e)
 * @name storeGet
 */
var storeGet = F4(function(db, storeName, decoder, key) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var request = store.get(key);
            request.onsuccess = function() {
                if (request.result === undefined) {
                    callback(_Scheduler_succeed(_Maybe_Nothing));
                } else {
                    var decoded = A2(_Json_run, decoder, request.result);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        callback(_Scheduler_succeed(_Maybe_Just(decoded.a)));
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                }
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> Task d (Maybe e)
 * @name storeGetIn
 */
var storeGetIn = F4(function(txn, storeName, decoder, key) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var request = store.get(key);
            request.onsuccess = function() {
                if (request.result === undefined) {
                    callback(_Scheduler_succeed(_Maybe_Nothing));
                } else {
                    var decoded = A2(_Json_run, decoder, request.result);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        callback(_Scheduler_succeed(_Maybe_Just(decoded.a)));
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                }
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> Task d (List e)
 * @name storeGetAll
 */
var storeGetAll = F4(function(db, storeName, decoder, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? store.getAll(range) : store.getAll();
            request.onsuccess = function() {
                var results = [];
                for (var i = 0; i < request.result.length; i++) {
                    var decoded = A2(_Json_run, decoder, request.result[i]);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        results.push(decoded.a);
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                        return;
                    }
                }
                callback(_Scheduler_succeed(_arrayToList(results)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> Task d (List e)
 * @name storeGetAllIn
 */
var storeGetAllIn = F4(function(txn, storeName, decoder, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? store.getAll(range) : store.getAll();
            request.onsuccess = function() {
                var results = [];
                for (var i = 0; i < request.result.length; i++) {
                    var decoded = A2(_Json_run, decoder, request.result[i]);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        results.push(decoded.a);
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                        return;
                    }
                }
                callback(_Scheduler_succeed(_arrayToList(results)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> Int -> Task d (List e)
 * @name storeGetAllWithLimit
 */
var storeGetAllWithLimit = F5(function(db, storeName, decoder, rangeJson, limit) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? store.getAll(range, limit) : store.getAll(null, limit);
            request.onsuccess = function() {
                var results = [];
                for (var i = 0; i < request.result.length; i++) {
                    var decoded = A2(_Json_run, decoder, request.result[i]);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        results.push(decoded.a);
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                        return;
                    }
                }
                callback(_Scheduler_succeed(_arrayToList(results)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> Task c ()
 * @name storeDelete
 */
var storeDelete = F3(function(db, storeName, key) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readwrite', callback);
            var store = txn.objectStore(storeName);
            var request = store.delete(key);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> Task c ()
 * @name storeDeleteIn
 */
var storeDeleteIn = F3(function(txn, storeName, key) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var request = store.delete(key);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> Task c ()
 * @name storeDeleteRange
 */
var storeDeleteRange = F3(function(db, storeName, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readwrite', callback);
            var store = txn.objectStore(storeName);
            var keyRange = _toKeyRange(rangeJson);
            var request = store.delete(keyRange);
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> Task b ()
 * @name storeClear
 */
var storeClear = F2(function(db, storeName) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readwrite', callback);
            var store = txn.objectStore(storeName);
            var request = store.clear();
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> Task b ()
 * @name storeClearIn
 */
var storeClearIn = F2(function(txn, storeName) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var request = store.clear();
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_Utils_Tuple0));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> Task c Int
 * @name storeCount
 */
var storeCount = F3(function(db, storeName, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? store.count(range) : store.count();
            request.onsuccess = function() {
                callback(_Scheduler_succeed(request.result));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> Task c Int
 * @name storeCountIn
 */
var storeCountIn = F3(function(txn, storeName, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? store.count(range) : store.count();
            request.onsuccess = function() {
                callback(_Scheduler_succeed(request.result));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> Task c (List d)
 * @name storeGetAllKeys
 */
var storeGetAllKeys = F3(function(db, storeName, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? store.getAllKeys(range) : store.getAllKeys();
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_arrayToList(request.result)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});


// INDEX OPERATIONS

/**
 * @canopy-type a -> String -> String -> b -> c -> Task d (Maybe e)
 * @name indexGet
 */
var indexGet = F5(function(db, storeName, indexName, decoder, key) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var request = idx.get(key);
            request.onsuccess = function() {
                if (request.result === undefined) {
                    callback(_Scheduler_succeed(_Maybe_Nothing));
                } else {
                    var decoded = A2(_Json_run, decoder, request.result);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        callback(_Scheduler_succeed(_Maybe_Just(decoded.a)));
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                }
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> c -> Task d (Maybe e)
 * @name indexGetIn
 */
var indexGetIn = F5(function(txn, storeName, indexName, decoder, key) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var request = idx.get(key);
            request.onsuccess = function() {
                if (request.result === undefined) {
                    callback(_Scheduler_succeed(_Maybe_Nothing));
                } else {
                    var decoded = A2(_Json_run, decoder, request.result);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        callback(_Scheduler_succeed(_Maybe_Just(decoded.a)));
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                }
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> c -> Task d (List e)
 * @name indexGetAll
 */
var indexGetAll = F5(function(db, storeName, indexName, decoder, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? idx.getAll(range) : idx.getAll();
            request.onsuccess = function() {
                var results = [];
                for (var i = 0; i < request.result.length; i++) {
                    var decoded = A2(_Json_run, decoder, request.result[i]);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        results.push(decoded.a);
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                        return;
                    }
                }
                callback(_Scheduler_succeed(_arrayToList(results)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> c -> Task d (List e)
 * @name indexGetAllIn
 */
var indexGetAllIn = F5(function(txn, storeName, indexName, decoder, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? idx.getAll(range) : idx.getAll();
            request.onsuccess = function() {
                var results = [];
                for (var i = 0; i < request.result.length; i++) {
                    var decoded = A2(_Json_run, decoder, request.result[i]);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        results.push(decoded.a);
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                        return;
                    }
                }
                callback(_Scheduler_succeed(_arrayToList(results)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> c -> Int -> Task d (List e)
 * @name indexGetAllWithLimit
 */
var indexGetAllWithLimit = F6(function(db, storeName, indexName, decoder, rangeJson, limit) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? idx.getAll(range, limit) : idx.getAll(null, limit);
            request.onsuccess = function() {
                var results = [];
                for (var i = 0; i < request.result.length; i++) {
                    var decoded = A2(_Json_run, decoder, request.result[i]);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        results.push(decoded.a);
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                        return;
                    }
                }
                callback(_Scheduler_succeed(_arrayToList(results)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> Task c (Maybe d)
 * @name indexGetKey
 */
var indexGetKey = F4(function(db, storeName, indexName, key) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var request = idx.getKey(key);
            request.onsuccess = function() {
                if (request.result === undefined) {
                    callback(_Scheduler_succeed(_Maybe_Nothing));
                } else {
                    callback(_Scheduler_succeed(_Maybe_Just(request.result)));
                }
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> Task c (List d)
 * @name indexGetAllKeys
 */
var indexGetAllKeys = F4(function(db, storeName, indexName, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? idx.getAllKeys(range) : idx.getAllKeys();
            request.onsuccess = function() {
                callback(_Scheduler_succeed(_arrayToList(request.result)));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> Task c Int
 * @name indexCount
 */
var indexCount = F4(function(db, storeName, indexName, rangeJson) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var range = _toKeyRange(rangeJson);
            var request = range !== undefined ? idx.count(range) : idx.count();
            request.onsuccess = function() {
                callback(_Scheduler_succeed(request.result));
            };
            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});


// CURSOR OPERATIONS

/**
 * @canopy-type a -> String -> b -> c -> String -> d -> e -> Task f e
 * @name cursorFold
 */
var cursorFold = F7(function(db, storeName, decoder, rangeJson, direction, step, init) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = store.openCursor(range, direction);
            var acc = init;

            request.onsuccess = function() {
                var cursor = request.result;
                if (cursor) {
                    var decoded = A2(_Json_run, decoder, cursor.value);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        acc = A2(step, decoded.a, acc);
                        cursor.continue();
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                } else {
                    callback(_Scheduler_succeed(acc));
                }
            };

            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> String -> d -> e -> Task f e
 * @name cursorFoldIn
 */
var cursorFoldIn = F7(function(txn, storeName, decoder, rangeJson, direction, step, init) {
    return _Scheduler_binding(function(callback) {
        try {
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = store.openCursor(range, direction);
            var acc = init;

            request.onsuccess = function() {
                var cursor = request.result;
                if (cursor) {
                    var decoded = A2(_Json_run, decoder, cursor.value);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        acc = A2(step, decoded.a, acc);
                        cursor.continue();
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                } else {
                    callback(_Scheduler_succeed(acc));
                }
            };

            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> String -> b -> c -> String -> d -> e -> Task f e
 * @name cursorFoldIndex
 */
var cursorFoldIndex = F8(function(db, storeName, indexName, decoder, rangeJson, direction, step, init) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var idx = store.index(indexName);
            var range = _toKeyRange(rangeJson);
            var request = idx.openCursor(range, direction);
            var acc = init;

            request.onsuccess = function() {
                var cursor = request.result;
                if (cursor) {
                    var decoded = A2(_Json_run, decoder, cursor.value);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        acc = A2(step, decoded.a, acc);
                        cursor.continue();
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                } else {
                    callback(_Scheduler_succeed(acc));
                }
            };

            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> String -> d -> e -> Task f e
 * @name cursorFoldWhile
 */
var cursorFoldWhile = F7(function(db, storeName, decoder, rangeJson, direction, step, init) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readonly', callback);
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = store.openCursor(range, direction);
            var acc = init;

            request.onsuccess = function() {
                var cursor = request.result;
                if (cursor) {
                    var decoded = A2(_Json_run, decoder, cursor.value);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        var result = A2(step, decoded.a, acc);
                        if (result.$ === (__canopy_debug ? 'Continue' : 0)) {
                            acc = result.a;
                            cursor.continue();
                        } else {
                            callback(_Scheduler_succeed(result.a));
                        }
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                } else {
                    callback(_Scheduler_succeed(acc));
                }
            };

            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});

/**
 * @canopy-type a -> String -> b -> c -> d -> String -> e -> Task f ()
 * @name cursorUpdate
 */
var cursorUpdate = F7(function(db, storeName, encoder, decoder, rangeJson, direction, action) {
    return _Scheduler_binding(function(callback) {
        try {
            var txn = _createTxn(db, [storeName], 'readwrite', callback);
            var store = txn.objectStore(storeName);
            var range = _toKeyRange(rangeJson);
            var request = store.openCursor(range, direction);

            request.onsuccess = function() {
                var cursor = request.result;
                if (cursor) {
                    var decoded = A2(_Json_run, decoder, cursor.value);
                    if (decoded.$ === (__canopy_debug ? 'Ok' : 0)) {
                        var act = action(decoded.a);
                        switch (act.$) {
                            case (__canopy_debug ? 'Keep' : 0):
                                cursor.continue();
                                break;
                            case (__canopy_debug ? 'Replace' : 1):
                                cursor.update(encoder(act.a));
                                cursor.continue();
                                break;
                            case (__canopy_debug ? 'Delete' : 2):
                                cursor.delete();
                                cursor.continue();
                                break;
                        }
                    } else {
                        callback(_Scheduler_fail(_codecError(decoded.a)));
                    }
                } else {
                    callback(_Scheduler_succeed(_Utils_Tuple0));
                }
            };

            request.onerror = function() {
                callback(_Scheduler_fail(_mapError(request.error)));
            };
        } catch (e) {
            callback(_Scheduler_fail(_mapError(e)));
        }
    });
});


// ============================================================================
// FEATURE DETECTION
// ============================================================================


/**
 * Check if IndexedDB is available.
 *
 * @canopy-type () -> Task Never Capability.Available
 * @name isAvailable
 */
var isAvailable = function(_unit) {
	return _Scheduler_binding(function(callback) {
		try {
			if (typeof indexedDB !== 'undefined' && indexedDB !== null) {
				callback(_Scheduler_succeed({ $: 'Supported' }));
			} else {
				callback(_Scheduler_succeed({ $: 'Unsupported' }));
			}
		} catch (e) {
			callback(_Scheduler_succeed({ $: 'Unsupported' }));
		}
	});
};
