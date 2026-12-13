// https://redpocket.channguyen.io.vn/p/<id> opened in the app: the invite-link join screen.
import { Redirect, useLocalSearchParams } from 'expo-router'

export default function PocketLink() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={{ pathname: '/pocket/[id]', params: { id, link: '1' } }} />
}
