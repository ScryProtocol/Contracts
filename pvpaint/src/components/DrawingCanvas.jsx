export default function DrawingCanvas({ prompt, submitted, onSubmit }) {
  function submitBlank() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 64, 64);
    onSubmit(c.toDataURL("image/png"));
  }
  return (
    <div className="card p-8 text-center max-w-md mx-auto">
      <p className="text-xl font-black">“{prompt}”</p>
      <p className="mt-2 opacity-60 font-semibold">Real canvas lands in Task 9.</p>
      <button className="btn btn-primary mt-4" onClick={submitBlank}>
        {submitted ? "Update submission" : "Submit drawing"}
      </button>
    </div>
  );
}
