export default function ErrorBanner({ message = 'Something went wrong' }: { message?: string }) {
  return (
    <div className="error-banner" role="alert">
      {message}
    </div>
  )
}
