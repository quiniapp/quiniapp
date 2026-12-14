/**
 * Mientras baja el chunk del login: el mismo shell que pinta `index.html`
 * (clases `.qs-*`, definidas ahí), así el reemplazo del shell por React no
 * mueve nada. El `display` va inline porque el CSS del shell solo muestra el
 * login con `html[data-auth='none']`, y acá también se llega tras un
 * validate/refresh denegado.
 */
export function LoginSkeleton() {
  return (
    <div className="qs-login" style={{ display: 'flex' }} aria-hidden="true">
      <div className="qs-art">
        <img src="/bg-login.svg" width={860} height={860} alt="" />
      </div>
      <div className="qs-pane">
        <div className="qs-card">
          <img
            className="qs-logo"
            src="/logo-example.png"
            width={300}
            height={102}
            alt=""
            fetchPriority="high"
          />
          <h3 className="qs-title">Iniciar Sesión</h3>
          <p className="qs-desc">Un nuevo día, nuevas oportunidades</p>
          <i />
          <i />
          <i className="qs-btn" />
        </div>
      </div>
    </div>
  );
}
