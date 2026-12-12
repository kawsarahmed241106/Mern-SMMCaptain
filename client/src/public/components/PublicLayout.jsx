import { Outlet } from 'react-router-dom';
import { SupportWidget } from './SupportWidget.jsx';

/** Wraps every public page with the floating support widget. */
export function PublicLayout() {
  return (
    <>
      <Outlet />
      <SupportWidget />
    </>
  );
}
