import { Component, type ErrorInfo, type ReactNode } from "react";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "./components/ui/button";

type Props = { children: ReactNode };
type State = { error: string | null; attempt: number };

export class WorkspaceBoundary extends Component<Props, State> {
  override state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Workspace failed:", error, info.componentStack);
  }

  override render() {
    if (this.state.error !== null) {
      return (
        <section className="workspace-panel" role="alert">
          <h2>Unable to load the workspace</h2>
          <p>{this.state.error}</p>
          <Button type="button" variant="outline" onClick={() => {
            this.setState((state) => ({ error: null, attempt: state.attempt + 1 }));
          }}>
            <RefreshCwIcon data-icon="inline-start" />
            Retry
          </Button>
        </section>
      );
    }
    return <div key={this.state.attempt}>{this.props.children}</div>;
  }
}
