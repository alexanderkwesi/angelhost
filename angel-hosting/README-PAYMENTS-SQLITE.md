# Domain payments and hosted SQLite

## Domain payment lifecycle

1. The customer selects a supported domain and Angel checks preliminary availability.
2. `/api/domains/purchase` validates the extension and creates a pending Flutterwave transaction.
3. The customer pays through the configured Flutterwave payment link.
4. A valid webhook with `FLW_WEBHOOK_SECRET_HASH`, or a manual admin confirmation after checking the provider dashboard, marks the payment successful.
5. Only then does Angel create a paid domain order. An operator registers the name with the registrar and marks it registered in Admin.

Configure `FLW_DOMAIN_PAYMENT_LINK` or `FLW_DOMAIN_LINKS_JSON` on the server. The extension price list is controlled by `ANGEL_DOMAIN_PRICES_JSON`. DNS availability is preliminary, not a registrar guarantee. If a duplicate order is paid, the later order is flagged for refund review.

## SQLite connection values

After attaching a database to a dynamic deployment, Angel injects:

```text
DATABASE_URL=sqlite:////data/<database-id>.sqlite3
SQLITE_PATH=/data/<database-id>.sqlite3
```

Examples:

```python
# SQLAlchemy
import os
from sqlalchemy import create_engine
engine = create_engine(os.environ["DATABASE_URL"])

# Python standard library
import os, sqlite3
connection = sqlite3.connect(os.environ["SQLITE_PATH"])
```

```js
// Node.js with better-sqlite3
const Database = require("better-sqlite3");
const db = new Database(process.env.SQLITE_PATH);

// Node.js with sqlite3
const sqlite3 = require("sqlite3");
const db = new sqlite3.Database(process.env.SQLITE_PATH);
```

The path is mounted inside the app container. Use the host-side storage location only for server administration and backups. SQLite is not a shared distributed database and should not be used as a multi-replica write store.
