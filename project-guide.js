(() => {
  const dialog = document.getElementById('projects-dialog');
  document.getElementById('projects-trigger').addEventListener('click', () => dialog.showModal());
  if (!('closedBy' in dialog)) {
    dialog.addEventListener('click', event => {
      if (event.target === dialog && event.clientX > dialog.getBoundingClientRect().right) dialog.close();
    });
  }
})();
