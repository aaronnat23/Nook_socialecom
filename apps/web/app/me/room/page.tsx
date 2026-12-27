import { Suspense } from 'react';
import { RoomPage } from '@/components/room/room-page';
import './room.css';
export const metadata = {
  title: 'Your room',
  description:
    'Build your place in 3D and see how things from small shops fit, at their real size.',
};
export default function Page() {
  return (
    <Suspense>
      <RoomPage />
    </Suspense>
  );
}
