import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";

export type WorkspaceCreateType = "moment" | "duration" | "relationship";

export function WorkspaceCreateDialog({
  open, onOpenChange, onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (type: WorkspaceCreateType) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add an item</DialogTitle>
          <DialogDescription>Choose an item type to open its creation form.</DialogDescription>
        </DialogHeader>
        <div className="workspace-create-choices">
          <Button type="button" variant="outline" onClick={() => onChoose("moment")}>Moment</Button>
          <Button type="button" variant="outline" onClick={() => onChoose("duration")}>Duration</Button>
          <Button type="button" variant="outline" onClick={() => onChoose("relationship")}>Relationship</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
