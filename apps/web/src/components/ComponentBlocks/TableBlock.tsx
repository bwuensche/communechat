import type { TableBlock as TableBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface TableBlockProps {
  block: TableBlockType;
}

export function TableBlock({ block }: TableBlockProps) {
  return (
    <div className={styles.tableWrapper}>
      <table
        className={`${styles.table} ${block.striped ? styles.tableStriped : ""}`}
      >
        <thead>
          <tr>
            {block.headers.map((header, i) => (
              <th key={i}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, ri) => (
            <tr key={ri}>
              {row.map((cell, ci) => (
                <td key={ci}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
