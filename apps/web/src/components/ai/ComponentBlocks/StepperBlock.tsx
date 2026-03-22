import type { StepperBlock as StepperBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface StepperBlockProps {
  block: StepperBlockType;
  messageId: string;
  channelId: string;
}

function getNodeClass(status: string): string {
  switch (status) {
    case "completed":
      return styles.stepperNodeCompleted ?? "";
    case "active":
      return styles.stepperNodeActive ?? "";
    case "error":
      return styles.stepperNodeError ?? "";
    default:
      return styles.stepperNodePending ?? "";
  }
}

function getLabelClass(status: string): string {
  switch (status) {
    case "completed":
      return styles.stepperStepLabelCompleted ?? "";
    case "active":
      return styles.stepperStepLabelActive ?? "";
    case "error":
      return styles.stepperStepLabelError ?? "";
    default:
      return "";
  }
}

function getNodeContent(status: string, index: number): string {
  if (status === "completed") return "✓";
  if (status === "error") return "✕";
  return String(index + 1);
}

export function StepperBlock({ block }: StepperBlockProps) {
  return (
    <div className={styles.stepperRail}>
      {block.steps.map((step, i) => {
        const isLast = i === block.steps.length - 1;
        const prevStep = i > 0 ? block.steps[i - 1] : null;
        const connectorCompleted = prevStep?.status === "completed";

        return (
          <div key={i} className={styles.stepperStep}>
            {i > 0 && (
              <div
                className={`${styles.stepperConnector} ${
                  connectorCompleted ? styles.stepperConnectorCompleted : ""
                }`}
                style={{
                  left: "-50%",
                  right: "50%",
                  position: "absolute",
                  top: "18px",
                  height: "2px",
                }}
              />
            )}
            {!isLast && (
              <div
                className={`${styles.stepperConnector} ${
                  step.status === "completed"
                    ? styles.stepperConnectorCompleted
                    : ""
                }`}
                style={{
                  left: "50%",
                  right: "-50%",
                  position: "absolute",
                  top: "18px",
                  height: "2px",
                }}
              />
            )}
            <div
              className={`${styles.stepperNode} ${getNodeClass(step.status)}`}
            >
              {getNodeContent(step.status, i)}
            </div>
            <div
              className={`${styles.stepperStepLabel} ${getLabelClass(step.status)}`}
            >
              {step.label}
            </div>
            {step.description && (
              <div className={styles.stepperStepDesc}>{step.description}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
