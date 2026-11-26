const { DatabaseSync } = require("node:sqlite")

function connect(filePath, { readOnly = false } = {}) {
  const db = new DatabaseSync(filePath, { readOnly, timeout: 2000, allowExtension: false })
  try {
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA cell_size_check = ON; PRAGMA foreign_keys = ON; PRAGMA cache_size = -8192")
    if (!readOnly) db.exec("PRAGMA journal_mode = DELETE; PRAGMA synchronous = EXTRA; PRAGMA fullfsync = ON; PRAGMA secure_delete = FAST")
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

module.exports = { connect }
