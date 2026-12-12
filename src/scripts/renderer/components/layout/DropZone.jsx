/** A drop target for the Layout dialog that marks itself while something is over it. */
import React from 'react';
import { useDroppable, } from '@dnd-kit/core';

/** A drop target that tells its children whether something is over it. */
function DropZone({ id, data, className, children, as: Tag = 'div', ...rest }


) {
  const { setNodeRef, isOver, active } = useDroppable({ id, data });
  const classes = [className, isOver ? 'is-over' : '', active ? 'is-dragging' : ''].filter(Boolean).join(' ');
  return <Tag ref={setNodeRef } className={classes} {...rest}>{children}</Tag>;
}

export default DropZone;
