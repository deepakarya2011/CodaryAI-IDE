import { useCallback, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';

interface ResizeHandleProps {
  orientation: 'vertical' | 'horizontal';
  onResize: (delta: number) => void;
  className?: string;
}

export function ResizeHandle({ orientation, onResize, className }: ResizeHandleProps) {
  const handleMouseDown = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      let lastPos = orientation === 'vertical' ? event.clientX : event.clientY;

      const onMouseMove = (moveEvent: globalThis.MouseEvent) => {
        const currentPos = orientation === 'vertical' ? moveEvent.clientX : moveEvent.clientY;
        const delta = currentPos - lastPos;
        lastPos = currentPos;
        onResize(delta);
      };

      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      document.body.style.cursor = orientation === 'vertical' ? 'col-resize' : 'row-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [orientation, onResize],
  );

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      onMouseDown={handleMouseDown}
      className={cn(
        'shrink-0 bg-nexus-border-subtle transition-colors hover:bg-nexus-accent/70',
        orientation === 'vertical' ? 'w-[3px] cursor-col-resize' : 'h-[3px] cursor-row-resize',
        className,
      )}
    />
  );
}
