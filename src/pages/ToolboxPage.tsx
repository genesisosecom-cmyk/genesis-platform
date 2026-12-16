import ToolboxView from '../brand/ToolboxView';

export default function ToolboxPage() {
  return (
    <div className="fade-in">
      <header className="page__header page__header--center">
        <h1 className="page__title">Baúl de herramientas</h1>
        <p className="page__lead">Plantillas, prompts y software para aplicar cada clase el mismo día.</p>
      </header>
      <ToolboxView />
    </div>
  );
}
