export function BrandLoading({ label = '화면을 준비하고 있습니다.' }: { label?: string }) {
  return <div className="brand-loading" role="status"><strong>AFTR.</strong><span>{label}</span></div>
}
