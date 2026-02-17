// F020: Server Management
// View all servers on the platform

import { useEffect } from "react";
import { useAdminStore } from "../../stores/admin";
import { AdminLayout } from "../../components/admin";
import styles from "../../components/admin/Admin.module.css";

export function AdminServers() {
  const { servers, serversLoading, serversError, fetchServers } =
    useAdminStore();

  useEffect(() => {
    fetchServers(0);
  }, []);

  return (
    <AdminLayout>
      <div>
        <h1
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "28px",
            marginBottom: "var(--space-8)",
          }}
        >
          Server Management
        </h1>

        {serversError && <div className={styles.error}>{serversError}</div>}

        {/* Servers Grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
            gap: "var(--space-6)",
          }}
        >
          {serversLoading && !servers.length ? (
            <div className={styles.loading}>
              <div className={styles.spinner} />
              Loading servers...
            </div>
          ) : servers.length === 0 ? (
            <div className={styles.empty}>No servers found</div>
          ) : (
            servers.map((server) => (
              <div
                key={server.id}
                className={styles.statCard}
                style={{ cursor: "pointer" }}
              >
                {server.iconUrl && (
                  <img
                    src={server.iconUrl}
                    alt={server.name}
                    style={{
                      width: "48px",
                      height: "48px",
                      borderRadius: "var(--radius-default)",
                    }}
                  />
                )}
                <div
                  style={{
                    fontWeight: "600",
                    color: "var(--color-text-primary)",
                    fontFamily: "var(--font-body)",
                  }}
                >
                  {server.name}
                </div>
                <div
                  style={{
                    fontSize: "12px",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  👥 {server.memberCount} members
                </div>
                <div
                  style={{
                    fontSize: "12px",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  #️⃣ {server.channelCount} channels
                </div>
                <div
                  style={{
                    fontSize: "11px",
                    color: "var(--color-text-secondary)",
                    marginTop: "var(--space-2)",
                  }}
                >
                  Created: {new Date(server.createdAt).toLocaleDateString()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </AdminLayout>
  );
}
