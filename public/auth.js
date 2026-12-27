const password = document.querySelector('#password');
const confirmation = document.querySelector('#password-confirmation');

if (password && confirmation) {
  function validateConfirmation() {
    confirmation.setCustomValidity(
      confirmation.value && confirmation.value !== password.value
        ? 'Passwords do not match.'
        : ''
    );
  }

  password.addEventListener('input', validateConfirmation);
  confirmation.addEventListener('input', validateConfirmation);
}
