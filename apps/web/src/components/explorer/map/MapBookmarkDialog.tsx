import { Dialog, DialogContent } from '../../ui/dialog';
import { Input } from '../../ui/input';
import { Button } from '../../ui/button';
import { EjectField } from '../../ui/eject-field';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onNameChange: (value: string) => void;
  onSave: () => void;
};

export default function MapBookmarkDialog({ open, onOpenChange, name, onNameChange, onSave }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Save this map view">
        <h2 className="mb-3 text-sm font-semibold">Save this map view</h2>
        <EjectField label="Name" htmlFor="bookmark-name" className="mb-3">
          <Input
            id="bookmark-name"
            title="Name for this saved view"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            maxLength={40}
          />
        </EjectField>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" title="Cancel saving view" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" title="Save map view" onClick={onSave}>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
