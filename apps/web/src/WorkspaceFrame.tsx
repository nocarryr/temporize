import type { ReactNode } from "react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "./components/ui/resizable";
import "./Workspace.css";

export function WorkspaceFrame({
  sidebar, editor, graph,
}: {
  sidebar: ReactNode;
  editor: ReactNode;
  graph: ReactNode;
}) {
  return (
    <div className="primary-workspace">
      <ResizablePanelGroup orientation="horizontal">
        <ResizablePanel defaultSize="24%" minSize="210px">
          {sidebar}
        </ResizablePanel>
        <ResizableHandle withHandle aria-label="Resize inventory" />
        <ResizablePanel minSize="350px">
          <ResizablePanelGroup orientation="vertical">
            <ResizablePanel defaultSize="45%" minSize="180px">
              {editor}
            </ResizablePanel>
            <ResizableHandle withHandle aria-label="Resize detail editor and graph" />
            <ResizablePanel minSize="150px">
              {graph}
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}
