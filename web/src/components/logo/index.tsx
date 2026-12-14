const Logo = () => {
  return (
    <div>
      <img
        src={'/logo-example.png'}
        alt={'QuiniApp Logo'}
        className={'w-[100px] lg:w-[140px] xl:w-[200px] h-auto'}
        // Tamaño real del archivo: el navegador reserva la proporción correcta antes de
        // descargarlo (con 200×200 reservaba un cuadrado y el contenido saltaba).
        width={300}
        height={102}
        fetchPriority="high"
        decoding="sync"
      />
    </div>
  );
};

export default Logo;
