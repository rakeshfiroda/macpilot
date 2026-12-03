import Foundation
import ProtocolKit
import SQLite3

/// Persistent replay protection: every accepted commandId and nonce is remembered until
/// well after the command expired, so a captured command cannot be replayed even across
/// agent restarts.
public final class ReplayStore: ReplayGuard, @unchecked Sendable {
    public enum StoreError: Error { case sqlite(String) }

    /// Rows are kept this long after expiry so that a clock moved backwards cannot reopen
    /// the window.
    public static let retentionAfterExpiryMs: Int64 = 24 * 60 * 60 * 1000

    private var db: OpaquePointer?
    private let lock = NSLock()
    private var lastPurge: Int64 = 0

    /// `path` nil means an in-memory database (tests).
    public init(path: String?) throws {
        let target = path ?? ":memory:"
        let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX
        guard sqlite3_open_v2(target, &db, flags, nil) == SQLITE_OK else {
            let msg = db.map { String(cString: sqlite3_errmsg($0)) } ?? "open failed"
            sqlite3_close(db)
            throw StoreError.sqlite(msg)
        }
        try exec("PRAGMA journal_mode=WAL;")
        try exec("CREATE TABLE IF NOT EXISTS seen (key TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);")
        try exec("CREATE INDEX IF NOT EXISTS seen_expires ON seen (expires_at);")
    }

    deinit { sqlite3_close(db) }

    public func checkAndRecord(commandId: String, nonce: String, expiresAt: Int64, now: Int64) throws -> Bool {
        try lock.withLock {
            if now - lastPurge > 60_000 {
                try run("DELETE FROM seen WHERE expires_at < ?;", [.int(now - Self.retentionAfterExpiryMs)])
                lastPurge = now
            }
            let keys = ["c:" + commandId, "n:" + nonce]
            for key in keys {
                if try exists(key) { return true }
            }
            try exec("BEGIN IMMEDIATE;")
            do {
                for key in keys { try run("INSERT INTO seen (key, expires_at) VALUES (?, ?);", [.text(key), .int(expiresAt)]) }
                try exec("COMMIT;")
            } catch {
                try? exec("ROLLBACK;")
                throw error
            }
            return false
        }
    }

    public func count() throws -> Int {
        try lock.withLock {
            var stmt: OpaquePointer?
            defer { sqlite3_finalize(stmt) }
            guard sqlite3_prepare_v2(db, "SELECT COUNT(*) FROM seen;", -1, &stmt, nil) == SQLITE_OK,
                  sqlite3_step(stmt) == SQLITE_ROW else { throw sqliteError() }
            return Int(sqlite3_column_int64(stmt, 0))
        }
    }

    // MARK: - SQLite helpers

    private enum Arg { case text(String), int(Int64) }

    private static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    private func sqliteError() -> StoreError { .sqlite(String(cString: sqlite3_errmsg(db))) }

    private func exec(_ sql: String) throws {
        guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else { throw sqliteError() }
    }

    private func prepare(_ sql: String, _ args: [Arg]) throws -> OpaquePointer? {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { throw sqliteError() }
        for (i, arg) in args.enumerated() {
            let idx = Int32(i + 1)
            switch arg {
            case .text(let s): sqlite3_bind_text(stmt, idx, s, -1, Self.transient)
            case .int(let n): sqlite3_bind_int64(stmt, idx, n)
            }
        }
        return stmt
    }

    private func run(_ sql: String, _ args: [Arg]) throws {
        let stmt = try prepare(sql, args)
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_step(stmt) == SQLITE_DONE else { throw sqliteError() }
    }

    private func exists(_ key: String) throws -> Bool {
        let stmt = try prepare("SELECT 1 FROM seen WHERE key = ? LIMIT 1;", [.text(key)])
        defer { sqlite3_finalize(stmt) }
        switch sqlite3_step(stmt) {
        case SQLITE_ROW: return true
        case SQLITE_DONE: return false
        default: throw sqliteError()
        }
    }
}
