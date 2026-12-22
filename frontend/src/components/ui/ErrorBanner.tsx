export default function ErrorBanner({ message = 'Something went wrong' }: { message?: string }) {
  return (
    <div className="card" role="alert">
      {message}
    </div>
  )
}
