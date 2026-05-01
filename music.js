
document.addEventListener("DOMContentLoaded", () => {
  const bgMusic = document.getElementById("bg-music");
  
  if (bgMusic) {
    bgMusic.volume = 0.5; // Keep it chill

    
    const savedTime = localStorage.getItem("musicTime");
    if (savedTime) {
      bgMusic.currentTime = parseFloat(savedTime);
    }

    
    bgMusic.play().catch((error) => {
      console.log("Browser blocked autoplay. Waiting for user to click anywhere.");
      
      
      document.body.addEventListener("click", () => {
        bgMusic.play();
      }, { once: true });
    });

    
    window.addEventListener("beforeunload", () => {
      localStorage.setItem("musicTime", bgMusic.currentTime);
    });
  }
});